# Хмарна синхронізація проектів — план робіт

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Проекти й кроки кожного користувача зберігаються в Supabase, редагуються офлайн і зливаються між його комп'ютерами за правилом «пізніша зміна поля перемагає».

**Architecture:** Локальний стан — рядки проектів і кроків з HLC-мітками на кожному полі плюс черга `dirty`, у файлі `projects-<userId>.json` (через наявні команди Rust). `ProjectsStore` зберігає публічний API, але будує дерево для інтерфейсу з рядків. `SyncService` відправляє чергу `upsert`-ом і докачує зміни з курсором; злиття по полях на сервері робить тригер Postgres, на клієнті — та сама функція злиття. Безпека — RLS.

**Tech Stack:** Angular 22 (signals, Vitest), supabase-js 2.119, `fractional-indexing` 4, Tauri 2, Rust 1.100, SQLx 0.9 (Postgres, runtime-tokio, rustls), Postgres 17 (Supabase).

**Spec:** `docs/superpowers/specs/2026-11-29-cloud-sync-design.md`

## Global Constraints

- Пароль від бази лише в `.env` (не комітиться); застосунок ходить у Supabase тільки з publishable-ключем і JWT.
- HLC: `<мс, 15 цифр>-<лічильник, 5 цифр>-<id пристрою, 8 hex>`, порівняння як рядків; у Postgres `text collate "C"`.
- Сервер відкидає мітку, що випереджає його час більш ніж на **10 хв** (повідомлення `hlc_in_future`).
- Довжина назв: крок ≤ **500**, проект ≤ **200** символів.
- Синхронізація: пачки до **500** рядків; докачка з `updated_at > cursor − 1 хв`, сторінки по **1000**; відкладений запуск **1 с** після зміни; періодичний — **60 с**; повтор після помилки з паузою, що подвоюється від **5 с** до **5 хв**.
- Позиції сусідів — `fractional-indexing`; сортувати звичайним порівнянням рядків (`a < b`), **не** `localeCompare`; рівні позиції — за `id`.
- Видалення — лише позначкою `deleted`; рядки ніколи не стираються.
- Тексти інтерфейсу українською.
- SQL-запити в Rust — лише runtime-API SQLx (`sqlx::query`, `raw_sql`), без макросів `query!`, щоб CI збирався без бази. Міграції в CI не запускаються; тести БД — `#[ignore]`.
- Робота ведеться в гілці `feature/cloud-sync`. Перед Task 1 поточні незакомічені зміни (інтерфейс за макетом, вхід, іконка, опис рішення) комітяться окремо — з дозволу власника.

## Review Focus

1. **Редагування, поки відправка в дорозі:** рядок, змінений між запитом і відповіддю, лишається в черзі — тест у Task 6 (`keeps rows edited during a push dirty`).
2. **Перше завантаження великого дерева:** дочірній рядок не може потрапити в пачку раніше за батька (FK відкладається лише в межах одного запиту) — тест у Task 5 (`orders pending steps parents first`) і Task 6 (`pushes 1200 steps in batches of 500, parents first`).
3. **Пошкоджений локальний файл:** застосунок стартує з порожнім станом без черги, нічого не відправляє й повністю докачує хмару — тест у Task 4 (`treats unreadable files as empty state`) і Task 6 (`restores everything from the cloud after a reset`).
4. **Вихід посеред синхронізації:** результат запиту, що повернувся після `stop()`, не потрапляє в стан (вже іншого) користувача — тест у Task 6 (`ignores responses that arrive after stop`).
5. **Закрили застосунок із невідправленими змінами й відкрили офлайн:** черга на місці — тест у Task 5 (`keeps the queue across close and open`).

---

### Task 1: Схема Postgres, RLS, бінарник міграцій і тести БД

**Files:**
- Create: `src-tauri/migrations/20261129120000_cloud_sync.sql`
- Create: `src-tauri/src/bin/migrate.rs`
- Create: `src-tauri/tests/db.rs`
- Modify: `src-tauri/Cargo.toml` (`default-run = "step-tree"` у `[package]`; `sqlx` + feature `uuid`; deps `tokio` з `macros, rt-multi-thread`, `dotenvy`, `uuid` з `v4`)
- Modify: `README.md` (розділ «База даних»: `cargo run --bin migrate`, `cargo test -- --ignored`)

**Interfaces:**
- Produces: таблиці `public.projects` і `public.steps` (стовпці нижче — від них залежать `db-rows.ts` у Task 6); помилки тригерів з текстами `hlc_in_future`, `parent_not_in_project`, `owner_mismatch`, `immutable_column`.

Схема (точні імена й типи):

```sql
projects: id uuid PK, owner_id uuid not null → auth.users on delete cascade,
          name text not null check (char_length(name) <= 200), name_hlc text collate "C" not null,
          deleted boolean not null default false, deleted_hlc text collate "C" not null,
          created_at timestamptz not null default now(), updated_at timestamptz not null default now()
steps:    id uuid PK, project_id uuid not null → projects on delete cascade,
          owner_id uuid not null → auth.users on delete cascade,
          parent_id uuid → steps deferrable initially deferred,
          position text collate "C" not null, placement_hlc text collate "C" not null,
          title text not null check (char_length(title) <= 500), title_hlc text collate "C" not null,
          done boolean not null default false, done_hlc text collate "C" not null,
          deleted boolean not null default false, deleted_hlc text collate "C" not null,
          created_at timestamptz not null default now(), updated_at timestamptz not null default now()
indexes:  projects(owner_id, updated_at, id), steps(owner_id, updated_at, id), steps(project_id)
```

Тригери `BEFORE INSERT OR UPDATE` (`security invoker`) на обох таблицях:
- кожна непорожня `*_hlc` з NEW, у якої мілісекундна частина `> extract(epoch from now()) * 1000 + 600000` → `raise exception 'hlc_in_future'`;
- на UPDATE: зміна `owner_id`, `project_id` або `created_at` → `raise exception 'immutable_column'`; для кожної групи полів — злиття:

```sql
if new.title_hlc <= old.title_hlc then
  new.title := old.title; new.title_hlc := old.title_hlc;
end if;
-- так само: done/done_hlc; parent_id+position/placement_hlc; deleted/deleted_hlc; projects.name/name_hlc
```
- `steps`: `parent_id` не null і немає кроку з цим id у тому самому `project_id` → `parent_not_in_project`; `owner_id` ≠ `projects.owner_id` → `owner_mismatch`;
- `new.updated_at := now()`.

RLS: окремі політики `select`, `insert`, `update` для `authenticated` з умовою `owner_id = (select auth.uid())`; політики `delete` немає. `grant select, insert, update … to authenticated; revoke all … from anon`. `alter publication supabase_realtime add table public.projects, public.steps`. RLS на `public._sqlx_migrations` — лише якщо таблиця вже існує (`to_regclass`), бо в тестах міграція виконується без мігратора.

- [ ] **Step 1: Написати тести БД у `src-tauri/tests/db.rs`**

Допоміжні функції: `tx_with_schema(&PgPool) -> Transaction` (begin; якщо `to_regclass('public.steps') is null` — `raw_sql(include_str!("../migrations/20261129120000_cloud_sync.sql"))`), `create_user(&mut tx, email) -> Uuid` (insert в `auth.users` з `email_confirmed_at = now()`), `act_as(&mut tx, Option<Uuid>)` (`reset role`; для `Some` — `set local role authenticated` + `set_config('request.jwt.claims', {"sub","role"}, true)`; для `None` — `set local role anon`), `hlc(ms_offset_from_now: i64, counter: u32) -> String`. Кожен тест: `#[tokio::test] #[ignore = "needs DATABASE_URL"]`, транзакція завжди відкочується.

Тести й ключові перевірки:
- `owner_reads_and_writes_own_rows` — insert проекту й кроку від імені власника, select повертає 1 рядок.
- `other_user_cannot_see_or_change_foreign_rows` — select від іншого користувача → 0 рядків; update → 0 рядків змінено; insert кроку в чужий проект з власним `owner_id` → помилка `owner_mismatch` або RLS.
- `anon_has_no_access` — select від `anon` → помилка «permission denied».
- `upsert_keeps_newer_values_per_field` — `insert … on conflict (id) do update set` усіх стовпців (так робить PostgREST) зі старішою `title_hlc` і новішою `done_hlc` → лишається стара назва й нова галочка.
- `same_timestamp_is_idempotent` — повторний upsert того самого рядка не змінює значень.
- `rejects_timestamps_from_the_future` — `title_hlc` = зараз + 11 хв → помилка містить `hlc_in_future`; + 9 хв → успіх.
- `rejects_parent_from_another_project` → `parent_not_in_project`.
- `owner_and_project_are_immutable` → `immutable_column`.
- `deletes_are_blocked` — `delete from steps` від власника → 0 рядків видалено.
- `parent_first_in_one_statement_is_accepted` — один `insert` з двох рядків, батько перед дитиною → успіх (тригер бачить рядки, вставлені раніше тим самим запитом).
- `child_before_parent_in_one_statement_is_rejected` — той самий `insert`, дитина перша → помилка `parent_not_in_project`. Тест фіксує, що клієнт мусить відправляти батьків першими (Task 5, Task 6).

- [ ] **Step 2: Запустити — тести мають падати** (файлу міграції ще немає)

Run: `cd src-tauri && cargo test --test db -- --ignored`
Expected: помилка компіляції `include_str!` — файл не знайдено.

- [ ] **Step 3: Написати міграцію** `src-tauri/migrations/20261129120000_cloud_sync.sql` за схемою вище.

- [ ] **Step 4: Запустити тести БД**

Run: `cd src-tauri && cargo test --test db -- --ignored`
Expected: усі 11 PASS (міграція виконується всередині транзакції й відкочується).

- [ ] **Step 5: Написати `src-tauri/src/bin/migrate.rs`**: `#[tokio::main] async fn main() -> Result<(), Box<dyn std::error::Error>>` — `dotenvy::dotenv().ok()` (знаходить `.env` у корені репозиторію), `PgPool::connect(&std::env::var("DATABASE_URL")?)`, `sqlx::migrate!("./migrations").run(&pool)`, друкує застосовані версії. Тести `db.rs` беруть `DATABASE_URL` так само.

- [ ] **Step 6: Перевірити, що збірка й CI-команди не зламалися**

Run: `cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`
Expected: PASS; попередження `unused dependency sqlx` зникло; тести БД — `ignored`.

- [ ] **Step 7: Застосувати міграцію до Supabase** (змінює робочу базу — виконувати лише після зелених тестів)

Run: `cd src-tauri && cargo run --bin migrate`
Expected: `applied 20261129120000/cloud sync`. Потім `cargo test --test db -- --ignored` знову PASS (тепер на застосованій схемі).

- [ ] **Step 8: Commit**

```bash
git add src-tauri/migrations src-tauri/src/bin src-tauri/tests src-tauri/Cargo.toml src-tauri/Cargo.lock README.md
git commit -m "feat(db): projects and steps schema with per-field merge and RLS"
```

---

### Task 2: Гібридний логічний годинник

**Files:**
- Create: `src/app/sync/hlc.ts`
- Test: `src/app/sync/hlc.spec.ts`

**Interfaces:**
- Produces: `nextHlc(last: string | null, nowMs: number, deviceId: string): string`; `observeHlc(last: string | null, remote: string): string`; `hlcMillis(hlc: string): number`; `newDeviceId(): string` (8 hex).

- [ ] **Step 1: Написати тести**

```ts
it('formats fixed-width stamps that sort as strings', () => {
  expect(nextHlc(null, 1_700_000_000_000, 'a1b2c3d4')).toBe('001700000000000-00000-a1b2c3d4');
});
it('bumps the counter when the wall clock has not moved', () => {
  const a = nextHlc(null, 5, 'aaaaaaaa');
  expect(nextHlc(a, 5, 'aaaaaaaa')).toBe('000000000000005-00001-aaaaaaaa');
  expect(nextHlc(a, 3, 'aaaaaaaa') > a).toBe(true); // годинник пішов назад
});
it('stays ahead of every observed remote stamp', () => {
  const remote = '000000000009999-00007-bbbbbbbb';
  const clock = observeHlc('000000000000001-00000-aaaaaaaa', remote);
  expect(nextHlc(clock, 2, 'aaaaaaaa') > remote).toBe(true);
});
it('rolls the counter over into the next millisecond', () => {
  expect(nextHlc('000000000000005-99999-aaaaaaaa', 5, 'aaaaaaaa')).toBe('000000000000006-00000-aaaaaaaa');
});
it('reads the wall time back', () => expect(hlcMillis('000000000000042-00003-aaaaaaaa')).toBe(42));
it('creates 8-hex device ids', () => expect(newDeviceId()).toMatch(/^[0-9a-f]{8}$/));
```

- [ ] **Step 2: Run** `npm test -- --watch=false` → FAIL (модуля немає).
- [ ] **Step 3: Реалізувати** `hlc.ts` (`observeHlc` = більша з двох рядків).
- [ ] **Step 4: Run** `npm test -- --watch=false` → PASS.
- [ ] **Step 5: Commit** `feat(sync): hybrid logical clock`

---

### Task 3: Рядки, злиття по полях і дерево з рядків

**Files:**
- Create: `src/app/sync/rows.ts`
- Test: `src/app/sync/rows.spec.ts`
- Modify: `package.json` (`npm i fractional-indexing@4`)

**Interfaces:**
- Produces:

```ts
export interface ProjectRow { id: string; ownerId: string; name: string; nameHlc: string;
  deleted: boolean; deletedHlc: string; createdAt: string; updatedAt: string | null }
export interface StepRow { id: string; projectId: string; ownerId: string;
  parentId: string | null; position: string; placementHlc: string;
  title: string; titleHlc: string; done: boolean; doneHlc: string;
  deleted: boolean; deletedHlc: string; updatedAt: string | null }
export function mergeProject(local: ProjectRow | undefined, remote: ProjectRow): ProjectRow
export function mergeStep(local: StepRow | undefined, remote: StepRow): StepRow
/** Дерево видимих кроків проекту; `collapsed` — особисті згортання. */
export function buildTree(steps: StepRow[], projectId: string, collapsed: Record<string, true>): Step[]
export function positionBetween(before: string | null, after: string | null): string
export function positionsFor(count: number): string[]
```

`Step` — наявний тип з `src/app/state/models.ts` (`done` у кроку з дітьми обчислюється з дітей, як `normalize` зараз).

- [ ] **Step 1: Написати тести** (фабрика `step(id, parentId, position, extra?)` з мітками `'…-00000-aaaaaaaa'`):
  - `mergeStep keeps the newer value of each field` — локально новіша назва, віддалено новіша галочка → у результаті обидві; `updatedAt` береться з віддаленого.
  - `mergeStep with equal stamps keeps local` — однакові мітки → значення локальні (ідемпотентність).
  - `mergeStep moves parent and position together` — новіша `placementHlc` переносить і `parentId`, і `position`.
  - `buildTree orders siblings by position, then id` — позиції `'a1','a0','a0'` з id `c,b,a` → порядок `a, b, c`… (рівні позиції за id).
  - `buildTree hides deleted steps and their descendants` — видалений батько з живою дитиною, що теж видалена → обидва зникають.
  - `buildTree reattaches a live child of a deleted parent to the nearest live ancestor` — A → B(deleted) → C(живий, не видалений) → C показується під A.
  - `buildTree breaks a move cycle at the newest move` — A.parent=B, B.parent=A, `placementHlc` A новіша → A на верхньому рівні, B під A.
  - `buildTree derives parent done from leaves and applies collapsed` — батько з двома листками (true, true) → `done: true`; `collapsed[A]` → `collapsed: true`.
  - `positionBetween sorts between neighbours` — `a < positionBetween(a, b) < b` звичайним порівнянням; `positionsFor(3)` зростають.
- [ ] **Step 2: Run** `npm test -- --watch=false` → FAIL.
- [ ] **Step 3: Реалізувати** `rows.ts` (`positionBetween`/`positionsFor` — обгортки `generateKeyBetween`/`generateNKeysBetween`). Розрив циклу: для кожного кроку йти вгору по живих предках; якщо крок повторився — у циклі обрати крок із найбільшою `placementHlc` і вважати його кореневим.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(sync): row merge and tree building`

---

### Task 4: Локальний стан версії 2 і перехід з версії 1

**Files:**
- Create: `src/app/sync/local-state.ts`
- Test: `src/app/sync/local-state.spec.ts`
- Move: `src/app/state/demo-data.ts` → `src/app/testing/sample-projects.ts` (функція `sampleProjects(): Project[]`, лише для тестів; із застосунку демо-дані прибираються)

**Interfaces:**
- Consumes: `ProjectRow`, `StepRow`, `positionsFor` (Task 3), `nextHlc`, `newDeviceId` (Task 2).
- Produces:

```ts
export interface LocalState { version: 2; deviceId: string; clock: string | null;
  projects: Record<string, ProjectRow>; steps: Record<string, StepRow>;
  dirty: { projects: string[]; steps: string[] }; cursor: string | null;
  ui: { selectedProjectId: string | null; collapsed: Record<string, true> } }
export function emptyState(deviceId?: string): LocalState
/** v2 як є; v1 (`{ projects: Project[], selectedProjectId }`) — конвертує; інше — null. */
export function readLocalState(raw: string | null, ownerId: string, nowMs: number): LocalState | null
```

- [ ] **Step 1: Написати тести:**
  - `keeps a version 2 state as is` — `readLocalState(JSON.stringify(state), …)` дорівнює `state`.
  - `converts a version 1 tree into dirty rows owned by the user` — з `sampleProjects()`: 3 проекти й усі кроки стали рядками з `ownerId`; усі id у `dirty`; порядок сусідів збережено (позиції зростають); `done` листків збережено; `collapsed` перенесено в `ui.collapsed`; `selectedProjectId` збережено; порядок проектів збережено через спадний `createdAt`.
  - `treats unreadable files as empty state` — `readLocalState('{oops', …)` → `null`; `readLocalState(null, …)` → `null` (стор потім бере `emptyState()` без черги).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Реалізувати** `local-state.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(sync): local state v2 with migration from v1`

---

### Task 5: `ProjectsStore` поверх рядків

**Files:**
- Modify: `src/app/state/projects-store.ts` (внутрішня реалізація; публічний API лишається)
- Modify: `src/app/state/tree.ts` (лишити `flatten`, `progressOf`, `countLeaves`, `hasParent`, `hasExpandedParent`; прибрати функції, що мутували вкладене дерево, якщо вони більше не використовуються)
- Test: `src/app/state/projects-store.spec.ts`; оновити `src/app/state/tree.spec.ts`

**Interfaces:**
- Consumes: Task 2–4.
- Produces (нове для `SyncService`; решта API — як зараз: `open`, `close`, `ready`, `projects`, `selectedProject`, `selectedProjectId`, `progress`, `progressOfProject`, `hasBranches`, `anyExpanded`, `selectProject`, `addProject`, `renameProject`, `deleteProject`, `addRootStep`, `addSibling`, `addChild`, `rename`, `remove`, `toggleDone`, `toggleCollapsed`, `setAllCollapsed`, `indent`, `outdent`):

```ts
readonly userId: Signal<string | null>;
readonly dirtyCount: Signal<number>;
readonly cursor: Signal<string | null>;
pendingRows(): { projects: ProjectRow[]; steps: StepRow[] }   // steps — батьки перед дітьми
markPushed(projects: ProjectRow[], steps: StepRow[]): void    // знімає з dirty лише ті самі об'єкти
mergeRemote(projects: ProjectRow[], steps: StepRow[]): void   // mergeProject/mergeStep + observeHlc, без dirty
setCursor(cursor: string): void
```

`projects()` — видимі проекти як `Project { id, name, steps: Step[] }` (наявний тип), новіші за `createdAt` першими; кожна зміна створює новий об'єкт рядка, ставить мітку `nextHlc` і додає id у `dirty`. Порожній або нечитабельний файл → `emptyState()` (демо-даних більше немає).

- [ ] **Step 1: Написати тести** (через `TestBed`, `StateStorage` у браузерному режимі на localStorage):
  - `starts empty for a new user` — `projects()` порожній, `dirtyCount()` 0.
  - `opens a version 1 file and queues everything for upload` — localStorage `step-tree.v1:<id>` з v1-знімком `sampleProjects()` → 3 проекти, `dirtyCount()` = кількість проектів + кроків.
  - `stamps and queues every edit` — `rename(id, 'X')` → у рядку нова `titleHlc` більша за попередню, id у `pendingRows().steps`.
  - `toggling a parent stamps every live leaf` — `toggleDone(parent)` → `done: true` і нові `doneHlc` у всіх листків гілки, батьківський рядок не змінюється.
  - `removing a step marks it and its descendants deleted` — зникають з `selectedProject().steps`, у рядках `deleted: true`.
  - `indent and outdent move with new positions` — `indent` робить крок останньою дитиною попереднього сусіда; `outdent` ставить його відразу після колишнього батька; `placementHlc` новіша.
  - `orders pending steps parents first` — новий батько й новий підкрок: у `pendingRows().steps` батько стоїть раніше.
  - `markPushed keeps rows edited during a push dirty` — взяти `pendingRows()`, змінити один крок, `markPushed(…)` → лише змінений лишився в черзі.
  - `mergeRemote applies newer fields without queueing them` — віддалений рядок із новішою назвою → назва оновлена, `dirtyCount()` не змінився, `clock` не менший за віддалену мітку.
  - `keeps the queue across close and open` — зміна, `close()`, `open(sameUser)` → `dirtyCount()` той самий.
  - `collapsing is personal and never queued` — `toggleCollapsed` не змінює `dirtyCount()`.
  - `clamps titles to the database limits` — `rename(id, 'я'.repeat(600))` → назва 500 символів; `renameProject(id, 'я'.repeat(300))` → 200. Інакше рядок назавжди застряг би в черзі через `check` у базі.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Переписати** `projects-store.ts` на `LocalState`; вибраний проект і згортання — в `ui`.
- [ ] **Step 4: Оновити** `src/app/app.spec.ts`: засівати v1-знімок `sampleProjects()` у localStorage замість демо-даних; очікування карток (`7 / 13 кроків · 53%` тощо) не змінюються.
- [ ] **Step 5: Run** `npm test -- --watch=false && npm run build` → PASS, без попереджень.
- [ ] **Step 6: Commit** `refactor(store): keep projects as synced rows`

---

### Task 6: `SyncService`, віддалений API і підставний сервер

**Files:**
- Create: `src/app/sync/remote.ts` — інтерфейс і `SupabaseRemote`
- Create: `src/app/sync/db-rows.ts` — `toDbProject`/`fromDbProject`, `toDbStep`/`fromDbStep` (camelCase ↔ snake_case стовпці з Task 1; `updated_at` клієнт не надсилає)
- Create: `src/app/sync/fake-remote.ts` — лише для тестів: сервер у пам'яті, що зливає рядки `mergeProject`/`mergeStep`, ставить `updatedAt` зі свого годинника, вміє бути офлайн, відкидати мітки з майбутнього й рахувати запити
- Create: `src/app/sync/sync.service.ts`
- Test: `src/app/sync/sync.service.spec.ts`, `src/app/sync/db-rows.spec.ts`

**Interfaces:**
- Consumes: `ProjectsStore` (Task 5), рядки (Task 3), `SUPABASE` (`src/app/auth/supabase.ts`).
- Produces:

```ts
export type RemoteError = { kind: 'network' | 'clock' | 'rejected' | 'auth'; message: string };
export interface RemoteApi {
  upsertProjects(rows: ProjectRow[]): Promise<RemoteError | null>;
  upsertSteps(rows: StepRow[]): Promise<RemoteError | null>;
  pullProjects(since: string | null, after: { updatedAt: string; id: string } | null, limit: number): Promise<ProjectRow[] | RemoteError>;
  pullSteps(since: string | null, after: { updatedAt: string; id: string } | null, limit: number): Promise<StepRow[] | RemoteError>;
  watch(onChange: () => void): () => void;   // Realtime postgres_changes на projects і steps
}
export const REMOTE_API: InjectionToken<RemoteApi>;   // factory: new SupabaseRemote(inject(SUPABASE))

export interface SyncStatus { state: 'idle' | 'syncing' | 'offline' | 'error'; pending: number;
  clockAhead: boolean; message: string | null }
@Injectable({ providedIn: 'root' }) export class SyncService {
  readonly status: Signal<SyncStatus>;
  start(): void;            // після store.open: перша синхронізація, таймер 60 с, online/focus, watch
  stop(): void;             // зупиняє все; запити, що повернуться пізніше, ігноруються
  syncNow(): Promise<void>; // один цикл; паралельні виклики чекають на поточний
}
```

`SupabaseRemote`: `upsert(rows, { onConflict: 'id' })`; помилка з `hlc_in_future` → `clock`; HTTP 401/403 або RLS → `auth`/`rejected`; `fetch`-збій → `network`. Сторінки: `order('updated_at').order('id')`, умова `updated_at > since` і keyset після `after`.

Цикл: `pendingRows()` → пачки по 500 (проекти, потім кроки) → при `rejected` пачки — поодинці, відхилені лишаються в черзі зі статусом `error` → `markPushed` для прийнятих → докачка `since = cursor − 60 с` сторінками по 1000 → `mergeRemote` → `setCursor(max(updatedAt))`. `network` → стан `offline` і повтор з паузою 5 с → 10 с → … → 5 хв; успіх скидає паузу. Зміна `store.dirtyCount()` → запуск через 1 с.

- [ ] **Step 1: Написати тести** (`vi.useFakeTimers()`, `FakeRemote` через `REMOTE_API`):
  - `db-rows round-trips rows` — `fromDbStep(toDbStep(row))` дорівнює `row` без `updatedAt`; ключі `toDbStep` — snake_case.
  - `uploads the queue and empties it` — після `syncNow()` сервер має рядки, `dirtyCount()` 0, `status().state` `'idle'`.
  - `pushes 1200 steps in batches of 500, parents first` — 3 запити `upsertSteps` (500/500/200); жоден рядок не йде раніше за свого батька.
  - `keeps rows edited during a push dirty` — сервер відповідає із затримкою, під час неї `rename` → після відповіді цей рядок лишається в черзі.
  - `pulls with a one minute overlap` — другий `pullSteps` отримує `since` = курсор − 60 000 мс.
  - `merges changes from another computer` — інший «клієнт» пише на сервер новішу назву → після `syncNow()` вона в сторі, черга порожня.
  - `restores everything from the cloud after a reset` — `emptyState()` без курсору → повна докачка, нічого не відправлено.
  - `goes offline and retries with growing pauses` — сервер офлайн: стан `offline`, повтори через 5 с, 10 с, 20 с; після повернення мережі — `idle` і пауза скинута.
  - `reports a clock ahead of the server` — сервер відкидає мітку → `clockAhead: true`, рядок у черзі.
  - `isolates a rejected row` — один рядок відхиляється: інші прийняті, відхилений лишився, стан `error`.
  - `syncs one second after a local edit` — `rename` → до 999 мс запитів немає, на 1000 мс — є.
  - `ignores responses that arrive after stop` — `stop()` під час запиту → відповідь не змінює стор.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Реалізувати** `db-rows.ts`, `fake-remote.ts`, `remote.ts`, `sync.service.ts`.
- [ ] **Step 4: Run** `npm test -- --watch=false` → PASS.
- [ ] **Step 5: Commit** `feat(sync): push, pull, retries and realtime trigger`

---

### Task 7: Підключення до застосунку, стан у сайдбарі, перевірка вживу

**Files:**
- Modify: `src/app/app.ts` (ефект: є користувач → `await store.open(id)`, потім `sync.start()`; немає → `sync.stop()`, `store.close()`)
- Modify: `src/app/projects/project-sidebar.html`, `.ts`, `.scss` (рядок стану замість «Дані зберігаються локально»)
- Modify: `src/app/app.spec.ts` (підставний `REMOTE_API`)
- Modify: `README.md` (розділ «Вхід» → «Вхід і синхронізація»)

**Interfaces:**
- Consumes: `SyncService.status`, `start`, `stop` (Task 6).

Тексти стану: `idle` → «Синхронізовано»; `syncing` → «Синхронізація…»; `offline` → «Офлайн · {changesLabel(pending)} у черзі» (при `pending` = 0 — просто «Офлайн»); `error` → «Помилка синхронізації» (повідомлення — у `title`); `clockAhead` → окремий рядок кольору `--danger`: «Перевірте час на комп'ютері».

`changesLabel(n: number): string` у `src/app/projects/changes-label.ts` — українська множина: 1, 21, 31… → «N зміна»; 2–4, 22–24… → «N зміни»; 0, 5–20, 25–30… → «N змін».

- [ ] **Step 1: Написати тести:**
  - `src/app/projects/changes-label.spec.ts`: `changesLabel(1)` «1 зміна», `(2)` «2 зміни», `(5)` «5 змін», `(11)` «11 змін», `(21)` «21 зміна», `(22)` «22 зміни».
  - `app.spec.ts` → `shows the sync state in the sidebar` — після старту з `FakeRemote` → «Синхронізовано».
  - `app.spec.ts` → `shows queued changes while offline` — `FakeRemote` офлайн, одна зміна → «Офлайн · 1 зміна в черзі».
  - `app.spec.ts` → `stops syncing on sign out` — після «Вийти» `FakeRemote` більше не отримує запитів.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Реалізувати** `changes-label.ts`, підключення в `app.ts` і рядок стану в сайдбарі.
- [ ] **Step 4: Run** `npm test -- --watch=false && npm run build` → PASS; `cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test` → PASS.
- [ ] **Step 5: Перевірити вживу** (`npm.cmd run tauri dev`): увійти; у Supabase з'явилися рядки (`select count(*) from steps` через пулер); у браузері (`ng serve`, той самий акаунт) — ті самі проекти; вимкнути мережу в обох, змінити назву кроку в одному й галочку того самого кроку в іншому, увімкнути — в обох обидві зміни.
- [ ] **Step 6: Commit** `feat(sync): wire sync into the app with status in the sidebar`
