use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

/// Стан до появи входу; переходить до першого користувача, що увійде на цьому пристрої.
const LEGACY_STATE_FILE: &str = "projects.json";

/// Ім'я файлу зі станом користувача. `scope` — id користувача Supabase (UUID); інші
/// символи відкидаємо, щоб значення з фронтенду не могло вийти за межі каталогу даних.
fn state_file_name(scope: &str) -> Result<String, String> {
    let valid = !scope.is_empty()
        && scope.len() <= 64
        && scope.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if valid {
        Ok(format!("projects-{scope}.json"))
    } else {
        Err("некоректний ідентифікатор користувача".to_string())
    }
}

/// Каталог даних застосунку: %APPDATA%/com.steptree.desktop
/// (на інших системах — відповідний каталог даних застосунку).
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

fn read_optional(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(json) => Ok(Some(json)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("не вдалося прочитати {}: {error}", path.display())),
    }
}

/// Читає стан користувача. Якщо його ще немає, а є файл зі стану до появи входу,
/// переносить той файл цьому користувачеві (один раз).
fn load_from(dir: &Path, scope: &str) -> Result<Option<String>, String> {
    let path = dir.join(state_file_name(scope)?);
    if let Some(json) = read_optional(&path)? {
        return Ok(Some(json));
    }
    let legacy = dir.join(LEGACY_STATE_FILE);
    let Some(json) = read_optional(&legacy)? else {
        return Ok(None);
    };
    fs::rename(&legacy, &path).map_err(|error| format!("{}: {error}", path.display()))?;
    Ok(Some(json))
}

fn save_to(dir: &Path, scope: &str, json: &str) -> Result<(), String> {
    let path = dir.join(state_file_name(scope)?);
    fs::create_dir_all(dir).map_err(|error| format!("{}: {error}", dir.display()))?;

    // Пишемо через тимчасовий файл, щоб не лишити обрізаний стан після збою.
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, json).map_err(|error| format!("{}: {error}", temp.display()))?;
    fs::rename(&temp, &path).map_err(|error| format!("{}: {error}", path.display()))
}

#[tauri::command]
fn load_state(app: AppHandle, scope: String) -> Result<Option<String>, String> {
    load_from(&data_dir(&app)?, &scope)
}

#[tauri::command]
fn save_state(app: AppHandle, scope: String, json: String) -> Result<(), String> {
    save_to(&data_dir(&app)?, &scope, &json)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Вікно відкривається таким, яким його закрили: розгорнутим або звичайним, з тим самим
    // розміром і місцем. Перший запуск — розгорнуте (`maximized` у tauri.conf.json).
    // Плагін реєструється до створення вікна, інакше не встигне його відновити.
    // Видимість і рамку не запам'ятовуємо: рамка завжди власна, а вікно завжди показується.
    #[cfg(desktop)]
    let builder = {
        use tauri_plugin_window_state::StateFlags;
        builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS,
                )
                .build(),
        )
    };

    builder
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            // Оновлення з GitHub Releases (підписані ключем StepTree) і перезапуск після них.
            #[cfg(desktop)]
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_state, save_state])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    const USER_A: &str = "0b9f3c2e-5a61-4c1e-9d3a-2f7e8c4b1a90";
    const USER_B: &str = "7d1e4a5b-2c3f-4e6a-8b9c-0d1e2f3a4b5c";

    /// Тимчасовий каталог, що прибирається після тесту.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("step-tree-test-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn accepts_uuid_scopes() {
        assert_eq!(
            state_file_name(USER_A).unwrap(),
            format!("projects-{USER_A}.json")
        );
    }

    #[test]
    fn rejects_scopes_that_could_escape_the_data_dir() {
        for scope in ["", "../secrets", "a/b", "a\\b", "x.json", &"a".repeat(65)] {
            assert!(state_file_name(scope).is_err(), "accepted {scope:?}");
        }
    }

    #[test]
    fn keeps_each_users_state_separate() {
        let dir = TempDir::new("separate");
        save_to(&dir.0, USER_A, r#"{"a":1}"#).unwrap();

        assert_eq!(
            load_from(&dir.0, USER_A).unwrap().as_deref(),
            Some(r#"{"a":1}"#)
        );
        assert_eq!(load_from(&dir.0, USER_B).unwrap(), None);
    }

    #[test]
    fn hands_legacy_state_to_the_first_user_only() {
        let dir = TempDir::new("legacy");
        fs::write(dir.0.join(LEGACY_STATE_FILE), r#"{"old":true}"#).unwrap();

        assert_eq!(
            load_from(&dir.0, USER_A).unwrap().as_deref(),
            Some(r#"{"old":true}"#)
        );
        assert!(!dir.0.join(LEGACY_STATE_FILE).exists());
        assert_eq!(load_from(&dir.0, USER_B).unwrap(), None);
        assert_eq!(
            load_from(&dir.0, USER_A).unwrap().as_deref(),
            Some(r#"{"old":true}"#)
        );
    }
}
