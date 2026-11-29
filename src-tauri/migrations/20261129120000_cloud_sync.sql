-- Хмарна синхронізація проектів (docs/superpowers/specs/2026-11-29-cloud-sync-design.md).
-- Кожен користувач бачить лише власні рядки. Видалення — позначкою `deleted`.
-- Кожне поле має HLC-мітку; тригер лишає значення з більшою міткою.

-- ---------- HLC ----------

-- <мілісекунди, 15 цифр>-<лічильник, 5 цифр>-<id пристрою, 8 hex>; порівнюється побайтово.
create domain public.hlc as text collate "C"
  check (value ~ '^[0-9]{15}-[0-9]{5}-[0-9a-f]{8}$');

create function public.assert_hlc_not_future(stamp public.hlc)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Мітка з майбутнього вигравала б усі конфлікти; допускаємо розбіжність годинників до 10 хв.
  if stamp is not null
     and split_part(stamp, '-', 1)::bigint > (extract(epoch from now()) * 1000)::bigint + 600000 then
    raise exception 'hlc_in_future' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------- Таблиці ----------

create table public.projects (
  id          uuid primary key,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) <= 200),
  name_hlc    public.hlc not null,
  deleted     boolean not null default false,
  deleted_hlc public.hlc not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.steps (
  id            uuid primary key,
  project_id    uuid not null references public.projects (id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,
  parent_id     uuid references public.steps (id) deferrable initially deferred,
  position      text collate "C" not null,
  placement_hlc public.hlc not null,
  title         text not null check (char_length(title) <= 500),
  title_hlc     public.hlc not null,
  done          boolean not null default false,
  done_hlc      public.hlc not null,
  deleted       boolean not null default false,
  deleted_hlc   public.hlc not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index projects_owner_updated_idx on public.projects (owner_id, updated_at, id);
create index steps_owner_updated_idx on public.steps (owner_id, updated_at, id);
create index steps_project_idx on public.steps (project_id);
create index steps_parent_idx on public.steps (parent_id);

-- ---------- Тригери: злиття по полях і цілісність ----------

create function public.projects_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.assert_hlc_not_future(new.name_hlc);
  perform public.assert_hlc_not_future(new.deleted_hlc);

  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id
       or new.created_at is distinct from old.created_at then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;

    if new.name_hlc <= old.name_hlc then
      new.name := old.name;
      new.name_hlc := old.name_hlc;
    end if;
    if new.deleted_hlc <= old.deleted_hlc then
      new.deleted := old.deleted;
      new.deleted_hlc := old.deleted_hlc;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger projects_before_write
  before insert or update on public.projects
  for each row execute function public.projects_before_write();

create function public.steps_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.assert_hlc_not_future(new.placement_hlc);
  perform public.assert_hlc_not_future(new.title_hlc);
  perform public.assert_hlc_not_future(new.done_hlc);
  perform public.assert_hlc_not_future(new.deleted_hlc);

  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id
       or new.project_id is distinct from old.project_id
       or new.created_at is distinct from old.created_at then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;

    if new.placement_hlc <= old.placement_hlc then
      new.parent_id := old.parent_id;
      new.position := old.position;
      new.placement_hlc := old.placement_hlc;
    end if;
    if new.title_hlc <= old.title_hlc then
      new.title := old.title;
      new.title_hlc := old.title_hlc;
    end if;
    if new.done_hlc <= old.done_hlc then
      new.done := old.done;
      new.done_hlc := old.done_hlc;
    end if;
    if new.deleted_hlc <= old.deleted_hlc then
      new.deleted := old.deleted;
      new.deleted_hlc := old.deleted_hlc;
    end if;
  else
    -- Власник кроку — завжди власник проекту (чужий проект RLS не покаже, тож теж сюди).
    if new.owner_id is distinct from
       (select p.owner_id from public.projects p where p.id = new.project_id) then
      raise exception 'owner_mismatch' using errcode = 'P0001';
    end if;
  end if;

  -- Батько — з того самого проекту. У пачці батько має йти раніше за дитину:
  -- тригер бачить лише рядки, вставлені раніше тим самим запитом.
  if new.parent_id is not null and not exists (
    select 1 from public.steps s where s.id = new.parent_id and s.project_id = new.project_id
  ) then
    raise exception 'parent_not_in_project' using errcode = 'P0001';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger steps_before_write
  before insert or update on public.steps
  for each row execute function public.steps_before_write();

-- ---------- Права ----------

alter table public.projects enable row level security;
alter table public.steps enable row level security;

create policy projects_select on public.projects
  for select to authenticated using (owner_id = (select auth.uid()));
create policy projects_insert on public.projects
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy projects_update on public.projects
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy steps_select on public.steps
  for select to authenticated using (owner_id = (select auth.uid()));
create policy steps_insert on public.steps
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy steps_update on public.steps
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Supabase за замовчуванням дає anon/authenticated усі права на нові таблиці.
-- Лишаємо тільки потрібне: видаляти рядки не може ніхто з клієнтів.
revoke all on table public.projects, public.steps from anon, authenticated;
grant select, insert, update on table public.projects, public.steps to authenticated;

revoke all on function public.assert_hlc_not_future(public.hlc) from public, anon, authenticated;
grant execute on function public.assert_hlc_not_future(public.hlc) to authenticated;

-- ---------- Realtime: сигнал клієнтам докачати зміни ----------

alter publication supabase_realtime add table public.projects, public.steps;

-- ---------- Службова таблиця SQLx не має бути видна через REST API ----------

do $$
begin
  if to_regclass('public._sqlx_migrations') is not null then
    execute 'alter table public._sqlx_migrations enable row level security';
    execute 'revoke all on table public._sqlx_migrations from anon, authenticated';
  end if;
end;
$$;
