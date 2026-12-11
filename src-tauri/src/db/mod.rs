//! SQLite connection setup and schema migrations.
//!
//! Migrations are plain SQL files applied in order and tracked with
//! `PRAGMA user_version`. Never edit an applied migration: add a new file.

use std::path::Path;

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

/// Ordered list of migrations. Index + 1 is the resulting `user_version`.
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/0001_users_settings.sql"),
    include_str!("migrations/0002_customers_services.sql"),
];

/// Opens (or creates) the database file, configures it and runs migrations.
pub fn open(path: &Path) -> AppResult<Connection> {
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    configure(&conn)?;
    migrate(&mut conn)?;
    Ok(conn)
}

/// In-memory database with the full schema, for tests.
#[cfg(test)]
pub fn open_in_memory() -> AppResult<Connection> {
    let mut conn = Connection::open_in_memory()?;
    configure(&conn)?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn configure(conn: &Connection) -> AppResult<()> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "busy_timeout", 5000)?;
    Ok(())
}

fn schema_version(conn: &Connection) -> AppResult<usize> {
    let version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    usize::try_from(version)
        .map_err(|_| AppError::Internal(format!("invalid schema version {version}")))
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    let current = schema_version(conn)?;
    if current > MIGRATIONS.len() {
        return Err(AppError::Internal(format!(
            "database schema v{current} is newer than this app (v{})",
            MIGRATIONS.len()
        )));
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let version = i64::try_from(index + 1)
            .map_err(|_| AppError::Internal("too many migrations".into()))?;
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_all_migrations() {
        let conn = open_in_memory().unwrap();
        assert_eq!(schema_version(&conn).unwrap(), MIGRATIONS.len());
    }

    #[test]
    fn migrate_is_idempotent() {
        let mut conn = open_in_memory().unwrap();
        migrate(&mut conn).unwrap();
        assert_eq!(schema_version(&conn).unwrap(), MIGRATIONS.len());
    }

    #[test]
    fn seeds_default_settings() {
        let conn = open_in_memory().unwrap();
        let currency: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'currency'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(currency, "MXN");
    }

    #[test]
    fn rejects_newer_schema() {
        let mut conn = open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 999).unwrap();
        assert!(matches!(migrate(&mut conn), Err(AppError::Internal(_))));
    }

    #[test]
    fn enforces_service_price_and_type_constraints() {
        let conn = open_in_memory().unwrap();
        assert!(
            conn.execute(
                "INSERT INTO services (name, pricing_type, price_cents) VALUES ('Mal', 'kg', 0)",
                [],
            )
            .is_err()
        );
        assert!(
            conn.execute(
                "INSERT INTO services (name, pricing_type, price_cents) VALUES ('Mal', 'liter', 100)",
                [],
            )
            .is_err()
        );
    }
}
