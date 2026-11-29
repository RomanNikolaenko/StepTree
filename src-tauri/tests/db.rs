//! Тести схеми Supabase: RLS, злиття по полях у тригерах, перевірки цілісності.
//!
//! Потрібен `DATABASE_URL` (пулер Supabase, див. `.env`), тому тести вимкнені за замовчуванням:
//! `cargo test --test db -- --ignored`. Кожен тест працює в транзакції, яка завжди
//! відкочується, тож після тестів у базі нічого не лишається. Якщо схеми ще немає,
//! міграція виконується всередині цієї ж транзакції.

use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use sqlx::postgres::PgPoolOptions;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

const MIGRATION: &str = include_str!("../migrations/20261129120000_cloud_sync.sql");

type Tx = Transaction<'static, Postgres>;

async fn pool() -> PgPool {
    dotenvy::dotenv().ok();
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL is not set");
    PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .expect("cannot connect to DATABASE_URL")
}

async fn tx_with_schema(pool: &PgPool) -> Tx {
    let mut tx = pool.begin().await.unwrap();
    let exists: bool = sqlx::query_scalar("select to_regclass('public.steps') is not null")
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    if !exists {
        sqlx::raw_sql(MIGRATION).execute(&mut *tx).await.unwrap();
    }
    tx
}

async fn create_user(tx: &mut Tx, email: &str) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query("reset role").execute(&mut **tx).await.unwrap();
    sqlx::query(
        "insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
         values ($1, 'authenticated', 'authenticated', $2, now(), now(), now())",
    )
    .bind(id)
    .bind(format!("{}-{email}", &id.to_string()[..8]))
    .execute(&mut **tx)
    .await
    .unwrap();
    id
}

/// `Some(user)` — запити від імені цього користувача, `None` — анонімно.
async fn act_as(tx: &mut Tx, user: Option<Uuid>) {
    sqlx::query("reset role").execute(&mut **tx).await.unwrap();
    match user {
        Some(id) => {
            sqlx::query("set local role authenticated")
                .execute(&mut **tx)
                .await
                .unwrap();
            let claims = serde_json::json!({ "sub": id, "role": "authenticated" }).to_string();
            sqlx::query("select set_config('request.jwt.claims', $1, true)")
                .bind(claims)
                .execute(&mut **tx)
                .await
                .unwrap();
        }
        None => {
            sqlx::query("set local role anon")
                .execute(&mut **tx)
                .await
                .unwrap();
        }
    }
}

/// Один «зараз» на весь прогін: інакше мітки, обчислені пізніше, були б новішими
/// незалежно від `counter`.
fn base_ms() -> i64 {
    static BASE: OnceLock<i64> = OnceLock::new();
    *BASE.get_or_init(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64
    })
}

/// HLC-мітка відносно початку прогону; `counter` упорядковує мітки в межах тесту.
fn hlc(ms_offset_from_now: i64, counter: u32) -> String {
    format!(
        "{:015}-{:05}-aaaaaaaa",
        base_ms() + ms_offset_from_now,
        counter
    )
}

/// Мітка в минулому: що більший `n`, то пізніша.
fn past(n: u32) -> String {
    hlc(-60_000, n)
}

async fn savepoint(tx: &mut Tx) {
    sqlx::query("savepoint probe")
        .execute(&mut **tx)
        .await
        .unwrap();
}

async fn rollback_to_savepoint(tx: &mut Tx) {
    sqlx::query("rollback to savepoint probe")
        .execute(&mut **tx)
        .await
        .unwrap();
}

async fn upsert_project(tx: &mut Tx, id: Uuid, owner: Uuid, name: &str, stamp: &str) {
    try_upsert_project(tx, id, owner, name, stamp)
        .await
        .unwrap();
}

async fn try_upsert_project(
    tx: &mut Tx,
    id: Uuid,
    owner: Uuid,
    name: &str,
    stamp: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into public.projects (id, owner_id, name, name_hlc, deleted, deleted_hlc)
         values ($1, $2, $3, $4, false, $4)
         on conflict (id) do update set owner_id = excluded.owner_id, name = excluded.name,
           name_hlc = excluded.name_hlc, deleted = excluded.deleted, deleted_hlc = excluded.deleted_hlc",
    )
    .bind(id)
    .bind(owner)
    .bind(name)
    .bind(stamp)
    .execute(&mut **tx)
    .await
    .map(|_| ())
}

/// Крок у тому вигляді, в якому його надсилає клієнт (усі поля з мітками).
#[derive(Clone)]
struct Step {
    id: Uuid,
    project: Uuid,
    owner: Uuid,
    parent: Option<Uuid>,
    position: &'static str,
    placement_hlc: String,
    title: &'static str,
    title_hlc: String,
    done: bool,
    done_hlc: String,
}

impl Step {
    fn new(project: Uuid, owner: Uuid, title: &'static str) -> Self {
        let stamp = past(1);
        Self {
            id: Uuid::new_v4(),
            project,
            owner,
            parent: None,
            position: "a0",
            placement_hlc: stamp.clone(),
            title,
            title_hlc: stamp.clone(),
            done: false,
            done_hlc: stamp,
        }
    }
}

/// Так само, як `upsert` у PostgREST: `on conflict (id) do update` усіх надісланих стовпців.
const UPSERT_STEPS: &str = "
    on conflict (id) do update set project_id = excluded.project_id, owner_id = excluded.owner_id,
      parent_id = excluded.parent_id, position = excluded.position,
      placement_hlc = excluded.placement_hlc, title = excluded.title,
      title_hlc = excluded.title_hlc, done = excluded.done, done_hlc = excluded.done_hlc,
      deleted = excluded.deleted, deleted_hlc = excluded.deleted_hlc";

async fn try_upsert_steps(tx: &mut Tx, steps: &[Step]) -> Result<(), sqlx::Error> {
    let mut sql = String::from(
        "insert into public.steps (id, project_id, owner_id, parent_id, position, placement_hlc,
           title, title_hlc, done, done_hlc, deleted, deleted_hlc) values ",
    );
    for i in 0..steps.len() {
        let b = i * 10;
        if i > 0 {
            sql.push_str(", ");
        }
        sql.push_str(&format!(
            "(${}, ${}, ${}, ${}, ${}, ${}, ${}, ${}, ${}, ${}, false, ${})",
            b + 1,
            b + 2,
            b + 3,
            b + 4,
            b + 5,
            b + 6,
            b + 7,
            b + 8,
            b + 9,
            b + 10,
            b + 6
        ));
    }
    sql.push_str(UPSERT_STEPS);
    // Зібрано лише з констант і номерів параметрів — даних користувача в SQL немає.
    let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
    for step in steps {
        query = query
            .bind(step.id)
            .bind(step.project)
            .bind(step.owner)
            .bind(step.parent)
            .bind(step.position)
            .bind(&step.placement_hlc)
            .bind(step.title)
            .bind(&step.title_hlc)
            .bind(step.done)
            .bind(&step.done_hlc);
    }
    query.execute(&mut **tx).await.map(|_| ())
}

async fn upsert_step(tx: &mut Tx, step: &Step) {
    try_upsert_steps(tx, std::slice::from_ref(step))
        .await
        .unwrap();
}

/// Користувач із проектом; запити далі йдуть від його імені.
async fn owner_with_project(tx: &mut Tx) -> (Uuid, Uuid) {
    let owner = create_user(tx, "owner@example.test").await;
    act_as(tx, Some(owner)).await;
    let project = Uuid::new_v4();
    upsert_project(tx, project, owner, "Проект", &past(1)).await;
    (owner, project)
}

async fn count(tx: &mut Tx, table: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select count(*) from public.{table}"
    )))
    .fetch_one(&mut **tx)
    .await
    .unwrap()
}

fn assert_db_error(result: Result<impl std::fmt::Debug, sqlx::Error>, needle: &str) {
    let error = result.expect_err("expected the database to reject the statement");
    let message = error.to_string();
    assert!(
        message.contains(needle),
        "expected error containing {needle:?}, got {message:?}"
    );
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn owner_reads_and_writes_own_rows() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    upsert_step(&mut tx, &Step::new(project, owner, "Перший крок")).await;

    assert_eq!(count(&mut tx, "projects").await, 1);
    assert_eq!(count(&mut tx, "steps").await, 1);
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn other_user_cannot_see_or_change_foreign_rows() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    upsert_step(&mut tx, &Step::new(project, owner, "Чужий крок")).await;
    let stranger = create_user(&mut tx, "stranger@example.test").await;
    act_as(&mut tx, Some(stranger)).await;

    assert_eq!(count(&mut tx, "projects").await, 0);
    assert_eq!(count(&mut tx, "steps").await, 0);
    let updated = sqlx::query("update public.steps set title = 'зламано'")
        .execute(&mut *tx)
        .await
        .unwrap();
    assert_eq!(updated.rows_affected(), 0);

    savepoint(&mut tx).await;
    let result = try_upsert_steps(&mut tx, &[Step::new(project, stranger, "Підкинутий")]).await;
    assert_db_error(result, "owner_mismatch");
    rollback_to_savepoint(&mut tx).await;

    // Навіть з «правильним» owner_id: тригер не бачить чужий проект (RLS) і відхиляє рядок
    // раніше, ніж до нього дійде перевірка політики INSERT.
    let result = try_upsert_steps(&mut tx, &[Step::new(project, owner, "Від чужого імені")]).await;
    assert_db_error(result, "owner_mismatch");
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn anon_has_no_access() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    act_as(&mut tx, None).await;

    let result = sqlx::query_scalar::<_, i64>("select count(*) from public.projects")
        .fetch_one(&mut *tx)
        .await;
    assert_db_error(result, "permission denied");
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn upsert_keeps_newer_values_per_field() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    let mut step = Step::new(project, owner, "Оригінал");
    step.title_hlc = past(5);
    step.done_hlc = past(5);
    upsert_step(&mut tx, &step).await;

    // Інший комп'ютер: назва змінена раніше (старіша мітка), галочка — пізніше.
    let mut incoming = step.clone();
    incoming.title = "Застаріла назва";
    incoming.title_hlc = past(3);
    incoming.done = true;
    incoming.done_hlc = past(7);
    upsert_step(&mut tx, &incoming).await;

    let (title, done): (String, bool) =
        sqlx::query_as("select title, done from public.steps where id = $1")
            .bind(step.id)
            .fetch_one(&mut *tx)
            .await
            .unwrap();
    assert_eq!(title, "Оригінал");
    assert!(done);
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn same_timestamp_is_idempotent() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    let step = Step::new(project, owner, "Перша версія");
    upsert_step(&mut tx, &step).await;

    let mut same_stamp = step.clone();
    same_stamp.title = "Інше значення з тією ж міткою";
    upsert_step(&mut tx, &same_stamp).await;

    let title: String = sqlx::query_scalar("select title from public.steps where id = $1")
        .bind(step.id)
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    assert_eq!(title, "Перша версія");
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn rejects_timestamps_from_the_future() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    let mut step = Step::new(project, owner, "Крок");

    step.title_hlc = hlc(11 * 60_000, 0);
    savepoint(&mut tx).await;
    assert_db_error(
        try_upsert_steps(&mut tx, std::slice::from_ref(&step)).await,
        "hlc_in_future",
    );
    rollback_to_savepoint(&mut tx).await;

    step.title_hlc = hlc(9 * 60_000, 0);
    upsert_step(&mut tx, &step).await;
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn rejects_parent_from_another_project() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, first) = owner_with_project(&mut tx).await;
    let second = Uuid::new_v4();
    upsert_project(&mut tx, second, owner, "Другий", &past(1)).await;
    let parent = Step::new(first, owner, "Батько");
    upsert_step(&mut tx, &parent).await;

    let mut child = Step::new(second, owner, "Дитина");
    child.parent = Some(parent.id);
    assert_db_error(
        try_upsert_steps(&mut tx, &[child]).await,
        "parent_not_in_project",
    );
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn owner_and_project_are_immutable() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, first) = owner_with_project(&mut tx).await;
    let second = Uuid::new_v4();
    upsert_project(&mut tx, second, owner, "Другий", &past(1)).await;
    let step = Step::new(first, owner, "Крок");
    upsert_step(&mut tx, &step).await;

    let result = sqlx::query("update public.steps set project_id = $1 where id = $2")
        .bind(second)
        .bind(step.id)
        .execute(&mut *tx)
        .await;
    assert_db_error(result, "immutable_column");
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn deletes_are_blocked() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    upsert_step(&mut tx, &Step::new(project, owner, "Крок")).await;

    let result = sqlx::query("delete from public.steps")
        .execute(&mut *tx)
        .await;
    assert_db_error(result, "permission denied");
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn parent_first_in_one_statement_is_accepted() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    let parent = Step::new(project, owner, "Батько");
    let mut child = Step::new(project, owner, "Дитина");
    child.parent = Some(parent.id);

    try_upsert_steps(&mut tx, &[parent, child]).await.unwrap();
    assert_eq!(count(&mut tx, "steps").await, 2);
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn child_before_parent_in_one_statement_is_rejected() {
    let pool = pool().await;
    let mut tx = tx_with_schema(&pool).await;
    let (owner, project) = owner_with_project(&mut tx).await;
    let parent = Step::new(project, owner, "Батько");
    let mut child = Step::new(project, owner, "Дитина");
    child.parent = Some(parent.id);

    assert_db_error(
        try_upsert_steps(&mut tx, &[child, parent]).await,
        "parent_not_in_project",
    );
    tx.rollback().await.unwrap();
}
