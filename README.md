# StepTree

Десктопний застосунок на Tauri 2.

| Шар        | Технології                              |
| ---------- | --------------------------------------- |
| Backend    | Rust 1.100, Cargo, Tauri 2, SQLx, Serde |
| Frontend   | Angular 22, TypeScript, SCSS            |
| База даних | PostgreSQL                              |
| Тести      | Vitest (Angular), `cargo test` (Rust)   |
| CI         | GitHub Actions                          |

## Вимоги

- Node.js 24 і npm
- Rust: версію 1.100.0 зафіксовано в `rust-toolchain.toml`, rustup встановить її сам
- [Системні залежності Tauri](https://tauri.app/start/prerequisites/) (на Windows: WebView2 і MSVC Build Tools)
- PostgreSQL, коли з'явиться код, що працює з базою

## Команди

```sh
npm install            # залежності фронтенду
npm run tauri dev      # запуск застосунку (Angular dev server + вікно Tauri)
npm run tauri build    # збірка інсталятора (у Windows — в один клік, без «Next», з іконкою StepTree)
npm test               # тести Angular (Vitest)
npx tauri icon src-tauri/icons/app-icon.svg   # перегенерувати іконки застосунку з лого
```

Rust (у папці `src-tauri`):

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt
```

## Релізи й оновлення

Версія застосунку одна — у `package.json` (`src-tauri/tauri.conf.json` бере її звідти).
Реліз збирає GitHub Actions (`.github/workflows/release.yml`), коли в репозиторій потрапляє тег `v*`:

```sh
npm version patch        # або minor / major: оновлює версію і створює тег vX.Y.Z
git push --follow-tags   # workflow збирає Windows, macOS і Linux і публікує реліз
```

Встановлений StepTree перевіряє `latest.json` з останнього релізу під час старту. Якщо є нова
версія, у сайдбарі з'являється кнопка «Оновити»; вручну — «Налаштування → Версія».

Оновлення підписуються ключем Tauri. Приватний ключ лежить поза репозиторієм
(`%USERPROFILE%\.tauri\steptree.key`), публічний — у `plugins.updater.pubkey`. Для збірки в CI
додайте секрет репозиторію (GitHub → Settings → Secrets and variables → Actions → New repository
secret) `TAURI_SIGNING_PRIVATE_KEY` із вмістом файлу `steptree.key`. Скопіювати його можна так:

```powershell
Get-Content "$env:USERPROFILE\.tauri\steptree.key" -Raw | Set-Clipboard
```

Ключ без пароля, тож `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` не потрібен (лише якщо згенеруєте ключ
із паролем).

Якщо приватний ключ загубиться, наявні встановлення не зможуть прийняти наступні оновлення.
Інсталятори не підписані сертифікатом Windows/Apple, тож система при першому запуску попередить.

## Макет

Інтерфейс зроблено за макетом [`.mock/mockup.html`](.mock/mockup.html):

- власний заголовок вікна (системна рамка вимкнена), світла й темна тема за налаштуванням системи;
- зліва список проектів із прогресом; новий проект — кнопка «+», перейменування — подвійний клік;
- всередині проекту — дерево кроків із наскрізною нумерацією `1`, `1.1`, `1.1.1` і чекбоксом у кожного рядка;
- чекбокс батьківського кроку має три стани: виконано, частково, не почато; клік по ньому позначає всю гілку;
- при наведенні на рядок — дії «+» (підкрок), «✎» (редагувати), «✕» (видалити); «Згорнути все» / «Розгорнути все» у шапці;
- клавіші під час редагування: `Enter` — наступний крок, `Tab` — зробити підкроком, `Shift+Tab` — підняти рівень, `Esc` — завершити.

## Вхід і синхронізація

Вхід і реєстрація — через Supabase Auth (пошта й пароль, з підтвердженням пошти листом).
Адреса проекту й publishable-ключ лежать у `src/app/auth/supabase.ts`: це публічні значення,
доступ до даних обмежують правила RLS у базі. Пароль від бази — лише в `.env` (не комітиться)
і в застосунок не потрапляє.

Кожен користувач бачить лише свої проекти. Вони зберігаються в Supabase і локально — окремим
файлом `projects-<id користувача>.json` у каталозі даних застосунку (команди `load_state` /
`save_state` у `src-tauri/src/lib.rs`; під `ng serve` у браузері — `localStorage`). Редагувати
можна без інтернету: зміни лягають у чергу й відправляються, щойно з'явиться зв'язок.
Кожне поле має свою HLC-мітку, тож правки різних полів з різних комп'ютерів зберігаються всі,
а однакового поля — перемагає пізніша. Стан синхронізації видно внизу сайдбару.

Як це влаштовано — `docs/superpowers/specs/2026-11-29-cloud-sync-design.md`; код — `src/app/sync/`.
Локальні проекти, створені до синхронізації, при першому вході переносяться в акаунт.

## База даних

Схема Supabase (таблиці `projects` і `steps`, злиття змін по полях, правила RLS) — у SQL-міграціях
`src-tauri/migrations/`. Потрібен `DATABASE_URL` у `.env`: рядок підключення через **session pooler**
Supabase (пряма адреса бази доступна лише через IPv6).

```sh
cd src-tauri
cargo run --bin migrate          # застосувати міграції
cargo test --test db -- --ignored   # тести схеми й RLS (у транзакціях, що відкочуються)
```

Міграції в CI не запускаються; тести бази там пропускаються.

## Структура

```
src/app/state/      модель даних, стор проектів і кроків, локальне сховище
src/app/sync/       синхронізація з Supabase: HLC, рядки, черга змін, SyncService
src/app/auth/       вхід і реєстрація (Supabase Auth)
src/app/shell/      заголовок вікна й лого
src/app/projects/   список проектів
src/app/steps/      дерево кроків із чекбоксами
src-tauri/          Rust-бекенд і конфігурація Tauri
.github/            GitHub Actions
```
