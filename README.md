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
npm run tauri build    # збірка інсталятора
npm test               # тести Angular (Vitest)
npx tauri icon src-tauri/icons/app-icon.svg   # перегенерувати іконки застосунку з лого
```

Rust (у папці `src-tauri`):

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt
```

## Макет

Інтерфейс зроблено за макетом [`.mock/mockup.html`](.mock/mockup.html):

- власний заголовок вікна (системна рамка вимкнена), світла й темна тема за налаштуванням системи;
- зліва список проектів із прогресом; новий проект — кнопка «+», перейменування — подвійний клік;
- всередині проекту — дерево кроків із наскрізною нумерацією `1`, `1.1`, `1.1.1` і чекбоксом у кожного рядка;
- чекбокс батьківського кроку має три стани: виконано, частково, не почато; клік по ньому позначає всю гілку;
- при наведенні на рядок — дії «+» (підкрок), «✎» (редагувати), «✕» (видалити); «Згорнути все» / «Розгорнути все» у шапці;
- клавіші під час редагування: `Enter` — наступний крок, `Tab` — зробити підкроком, `Shift+Tab` — підняти рівень, `Esc` — завершити.

## Вхід

Вхід і реєстрація — через Supabase Auth (пошта й пароль, з підтвердженням пошти листом).
Адреса проекту й publishable-ключ лежать у `src/app/auth/supabase.ts`: це публічні значення,
доступ до даних обмежуватимуть правила RLS у базі. Пароль від бази — лише в `.env` (не комітиться)
і в застосунок не потрапляє.

Поки що проекти зберігаються локально, окремим файлом для кожного користувача:
`projects-<id користувача>.json` у каталозі даних застосунку (команди `load_state` / `save_state`
у `src-tauri/src/lib.rs`); під `ng serve` у браузері — у `localStorage`. Файл `projects.json`,
що лишився з часів до входу, переходить до першого користувача, який увійде на цьому пристрої.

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
src/app/state/      модель даних, операції над деревом кроків, сховище
src/app/auth/       вхід і реєстрація (Supabase Auth)
src/app/shell/      заголовок вікна й лого
src/app/projects/   список проектів
src/app/steps/      дерево кроків із чекбоксами
src-tauri/          Rust-бекенд і конфігурація Tauri
.github/            GitHub Actions
```
