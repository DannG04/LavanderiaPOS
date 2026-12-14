//! Users, PIN hashing and login throttling.
//!
//! Pure domain logic over a `rusqlite::Connection`; commands stay thin.

use std::time::{Duration, Instant};

use argon2::Argon2;
use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::error::{AppError, AppResult};

pub const PIN_MIN_LEN: usize = 4;
pub const PIN_MAX_LEN: usize = 6;
pub const NAME_MAX_LEN: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Admin,
    Cashier,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Cashier => "cashier",
        }
    }

    fn parse(value: &str) -> AppResult<Self> {
        match value {
            "admin" => Ok(Self::Admin),
            "cashier" => Ok(Self::Cashier),
            other => Err(AppError::Internal(format!("unknown role '{other}'"))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub id: i64,
    pub name: String,
    pub role: Role,
}

pub fn validate_pin(pin: &str) -> AppResult<()> {
    let len_ok = (PIN_MIN_LEN..=PIN_MAX_LEN).contains(&pin.len());
    if len_ok && pin.bytes().all(|b| b.is_ascii_digit()) {
        Ok(())
    } else {
        Err(AppError::Validation("pin must be 4 to 6 digits"))
    }
}

/// Trims and validates a display name, returning the normalized value.
pub fn normalize_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.chars().count() > NAME_MAX_LEN {
        return Err(AppError::Validation("name must be 1 to 50 characters"));
    }
    Ok(trimmed.to_owned())
}

pub fn hash_pin(pin: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pin.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|e| AppError::Internal(format!("pin hashing failed: {e}")))
}

fn verify_pin(pin: &str, stored_hash: &str) -> bool {
    PasswordHash::new(stored_hash)
        .map(|parsed| {
            Argon2::default()
                .verify_password(pin.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

pub fn needs_setup(conn: &Connection) -> AppResult<bool> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))?;
    Ok(count == 0)
}

/// Creates the first administrator. Fails if any user already exists.
pub fn create_initial_admin(conn: &mut Connection, name: &str, pin: &str) -> AppResult<User> {
    let name = normalize_name(name)?;
    validate_pin(pin)?;
    let pin_hash = hash_pin(pin)?;

    let tx = conn.transaction()?;
    let count: i64 = tx.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))?;
    if count > 0 {
        return Err(AppError::SetupAlreadyDone);
    }
    tx.execute(
        "INSERT INTO users (name, pin_hash, role) VALUES (?1, ?2, ?3)",
        params![name, pin_hash, Role::Admin.as_str()],
    )?;
    let id = tx.last_insert_rowid();
    tx.commit()?;

    Ok(User {
        id,
        name,
        role: Role::Admin,
    })
}

pub fn list_active_users(conn: &Connection) -> AppResult<Vec<User>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, role FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;
    rows.map(|row| {
        let (id, name, role) = row?;
        Ok(User {
            id,
            name,
            role: Role::parse(&role)?,
        })
    })
    .collect()
}

/// Verifies `pin` for an active user. Unknown, inactive and wrong-PIN cases
/// all return `InvalidCredentials` so the UI cannot enumerate users.
pub fn authenticate(conn: &Connection, user_id: i64, pin: &str) -> AppResult<User> {
    let row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT name, role, pin_hash FROM users WHERE id = ?1 AND active = 1",
            params![user_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    match row {
        Some((name, role, pin_hash)) if verify_pin(pin, &pin_hash) => Ok(User {
            id: user_id,
            name,
            role: Role::parse(&role)?,
        }),
        _ => Err(AppError::InvalidCredentials),
    }
}

/// Verifies `pin` for an active administrator (e.g. supervisor overrides).
pub fn authenticate_admin(conn: &Connection, user_id: i64, pin: &str) -> AppResult<User> {
    let user = authenticate(conn, user_id, pin)?;
    if user.role == Role::Admin {
        Ok(user)
    } else {
        Err(AppError::Forbidden)
    }
}

/// Locks login for `LOCKOUT` after `MAX_FAILURES` consecutive failures.
#[derive(Debug, Default)]
pub struct LoginThrottle {
    failures: u32,
    locked_until: Option<Instant>,
}

impl LoginThrottle {
    pub const MAX_FAILURES: u32 = 5;
    pub const LOCKOUT: Duration = Duration::from_secs(30);

    pub fn check(&self, now: Instant) -> AppResult<()> {
        match self.locked_until {
            Some(until) if until > now => {
                let remaining = until.duration_since(now).as_secs_f64().ceil();
                // Remaining is at most LOCKOUT (30 s), so the cast cannot truncate.
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                Err(AppError::LockedOut(remaining as u64))
            }
            _ => Ok(()),
        }
    }

    pub fn record_failure(&mut self, now: Instant) {
        self.failures += 1;
        if self.failures >= Self::MAX_FAILURES {
            self.locked_until = Some(now + Self::LOCKOUT);
            self.failures = 0;
        }
    }

    pub fn record_success(&mut self) {
        self.failures = 0;
        self.locked_until = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn conn_with_admin() -> (Connection, User) {
        let mut conn = db::open_in_memory().unwrap();
        let admin = create_initial_admin(&mut conn, "  Ana  ", "1234").unwrap();
        (conn, admin)
    }

    #[test]
    fn validate_pin_accepts_4_to_6_digits() {
        for pin in ["1234", "12345", "123456"] {
            assert!(validate_pin(pin).is_ok(), "{pin}");
        }
    }

    #[test]
    fn validate_pin_rejects_bad_input() {
        for pin in ["", "123", "1234567", "12a4", "12 34", "١٢٣٤"] {
            assert!(validate_pin(pin).is_err(), "{pin}");
        }
    }

    #[test]
    fn normalize_name_trims_and_limits_length() {
        assert_eq!(normalize_name("  Ana ").unwrap(), "Ana");
        assert!(normalize_name("   ").is_err());
        assert!(normalize_name(&"x".repeat(51)).is_err());
        assert!(normalize_name(&"ñ".repeat(50)).is_ok());
    }

    #[test]
    fn needs_setup_until_admin_exists() {
        let mut conn = db::open_in_memory().unwrap();
        assert!(needs_setup(&conn).unwrap());
        create_initial_admin(&mut conn, "Ana", "1234").unwrap();
        assert!(!needs_setup(&conn).unwrap());
    }

    #[test]
    fn initial_admin_is_created_once() {
        let (mut conn, admin) = conn_with_admin();
        assert_eq!(admin.name, "Ana");
        assert_eq!(admin.role, Role::Admin);
        assert!(matches!(
            create_initial_admin(&mut conn, "Otro", "9999"),
            Err(AppError::SetupAlreadyDone)
        ));
    }

    #[test]
    fn pin_is_not_stored_in_plain_text() {
        let (conn, admin) = conn_with_admin();
        let stored: String = conn
            .query_row(
                "SELECT pin_hash FROM users WHERE id = ?1",
                [admin.id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(stored.starts_with("$argon2"));
        assert!(!stored.contains("1234"));
    }

    #[test]
    fn authenticate_with_correct_pin() {
        let (conn, admin) = conn_with_admin();
        assert_eq!(authenticate(&conn, admin.id, "1234").unwrap(), admin);
        assert_eq!(authenticate_admin(&conn, admin.id, "1234").unwrap(), admin);
    }

    #[test]
    fn authenticate_admin_rejects_cashier() {
        let (conn, _) = conn_with_admin();
        let hash = hash_pin("4321").unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Luis', ?1, 'cashier')",
            params![hash],
        )
        .unwrap();
        let cashier_id = conn.last_insert_rowid();
        assert!(matches!(
            authenticate_admin(&conn, cashier_id, "4321"),
            Err(AppError::Forbidden)
        ));
    }

    #[test]
    fn authenticate_rejects_wrong_pin_unknown_and_inactive_users() {
        let (conn, admin) = conn_with_admin();
        assert!(matches!(
            authenticate(&conn, admin.id, "0000"),
            Err(AppError::InvalidCredentials)
        ));
        assert!(matches!(
            authenticate(&conn, 999, "1234"),
            Err(AppError::InvalidCredentials)
        ));

        conn.execute("UPDATE users SET active = 0 WHERE id = ?1", [admin.id])
            .unwrap();
        assert!(matches!(
            authenticate(&conn, admin.id, "1234"),
            Err(AppError::InvalidCredentials)
        ));
        assert!(list_active_users(&conn).unwrap().is_empty());
    }

    #[test]
    fn list_active_users_returns_admin() {
        let (conn, admin) = conn_with_admin();
        assert_eq!(list_active_users(&conn).unwrap(), vec![admin]);
    }

    #[test]
    fn throttle_locks_after_max_failures_and_expires() {
        let mut throttle = LoginThrottle::default();
        let t0 = Instant::now();
        for _ in 0..LoginThrottle::MAX_FAILURES - 1 {
            throttle.record_failure(t0);
            assert!(throttle.check(t0).is_ok());
        }
        throttle.record_failure(t0);
        assert!(matches!(throttle.check(t0), Err(AppError::LockedOut(30))));
        assert!(matches!(
            throttle.check(t0 + Duration::from_millis(29_500)),
            Err(AppError::LockedOut(1))
        ));
        assert!(throttle.check(t0 + LoginThrottle::LOCKOUT).is_ok());
    }

    #[test]
    fn throttle_resets_on_success() {
        let mut throttle = LoginThrottle::default();
        let t0 = Instant::now();
        for _ in 0..LoginThrottle::MAX_FAILURES - 1 {
            throttle.record_failure(t0);
        }
        throttle.record_success();
        throttle.record_failure(t0);
        assert!(throttle.check(t0).is_ok());
    }
}
