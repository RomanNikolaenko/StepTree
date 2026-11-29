//! Застосовує SQL-міграції з `src-tauri/migrations` до бази з `DATABASE_URL`.
//!
//! Запуск: `cd src-tauri && cargo run --bin migrate`. `DATABASE_URL` береться з оточення
//! або з `.env` у корені репозиторію (пулер Supabase). У застосунок цей бінарник не входить.

use std::error::Error;

use sqlx::PgPool;

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    dotenvy::dotenv().ok();
    let url = std::env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?;
    let pool = PgPool::connect(&url).await?;

    let migrator = sqlx::migrate!("./migrations");
    migrator.run(&pool).await?;

    let applied: Vec<(i64, String)> =
        sqlx::query_as("select version, description from _sqlx_migrations order by version")
            .fetch_all(&pool)
            .await?;
    for (version, description) in applied {
        println!("applied {version}/{description}");
    }
    Ok(())
}
