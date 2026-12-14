use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::Connection;

use crate::auth::{LoginThrottle, Role, User};
use crate::error::{AppError, AppResult};
use crate::hardware::printer::MockPrinter;

/// Shared application state managed by Tauri.
///
/// Locks are short-lived: never hold one across slow I/O or another lock
/// acquisition in a different order (order: db -> session -> throttle).
pub struct AppState {
    db: Mutex<Connection>,
    session: Mutex<Option<User>>,
    throttle: Mutex<LoginThrottle>,
    mock_printer: Arc<MockPrinter>,
    backups_dir: PathBuf,
}

impl AppState {
    #[cfg(test)]
    pub fn new(conn: Connection) -> Self {
        Self::with_backups_dir(conn, std::env::temp_dir().join("lavanderia-pos-backups"))
    }

    pub fn with_backups_dir(conn: Connection, backups_dir: PathBuf) -> Self {
        Self {
            db: Mutex::new(conn),
            session: Mutex::new(None),
            throttle: Mutex::new(LoginThrottle::default()),
            mock_printer: Arc::new(MockPrinter::new()),
            backups_dir,
        }
    }

    pub fn backups_dir(&self) -> &Path {
        &self.backups_dir
    }

    pub fn mock_printer(&self) -> Arc<MockPrinter> {
        Arc::clone(&self.mock_printer)
    }

    pub fn db(&self) -> AppResult<MutexGuard<'_, Connection>> {
        lock(&self.db)
    }

    pub fn session(&self) -> AppResult<MutexGuard<'_, Option<User>>> {
        lock(&self.session)
    }

    pub fn throttle(&self) -> AppResult<MutexGuard<'_, LoginThrottle>> {
        lock(&self.throttle)
    }

    /// Returns the logged-in user or `Unauthenticated`. Use in every
    /// command that requires a session.
    pub fn require_user(&self) -> AppResult<User> {
        self.session()?.clone().ok_or(AppError::Unauthenticated)
    }

    /// Returns the logged-in administrator, or `Unauthenticated` / `Forbidden`.
    pub fn require_admin(&self) -> AppResult<User> {
        let user = self.require_user()?;
        if user.role == Role::Admin {
            Ok(user)
        } else {
            Err(AppError::Forbidden)
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> AppResult<MutexGuard<'_, T>> {
    mutex
        .lock()
        .map_err(|_| AppError::Internal("state lock poisoned".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn require_user_rejects_empty_session() {
        let state = AppState::new(db::open_in_memory().unwrap());
        assert!(matches!(
            state.require_user(),
            Err(AppError::Unauthenticated)
        ));
    }

    #[test]
    fn require_admin_rejects_cashier_and_accepts_admin() {
        let state = AppState::new(db::open_in_memory().unwrap());
        *state.session().unwrap() = Some(User {
            id: 2,
            name: "Luis".into(),
            role: Role::Cashier,
        });
        assert!(matches!(state.require_admin(), Err(AppError::Forbidden)));

        *state.session().unwrap() = Some(User {
            id: 1,
            name: "Ana".into(),
            role: Role::Admin,
        });
        assert_eq!(state.require_admin().unwrap().role, Role::Admin);
    }
}
