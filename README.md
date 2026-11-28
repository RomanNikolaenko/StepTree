# StepTree

Десктопний застосунок на Tauri 2.

| Шар       | Технології                               |
| --------- | ---------------------------------------- |
| Backend   | Rust 1.100, Cargo, Tauri 2, SQLx, Serde  |
| Frontend  | Angular 22, TypeScript, SCSS             |
| База даних| PostgreSQL                               |
| Тести     | Vitest (Angular), `cargo test` (Rust)    |
| CI        | GitHub Actions                           |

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
```

Rust (у папці `src-tauri`):

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt
```

## Структура

```
src/          Angular-застосунок
src-tauri/    Rust-бекенд і конфігурація Tauri
.github/      GitHub Actions
```
