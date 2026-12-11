use std::time::Instant;

use serde::Serialize;
use tauri::State;

use crate::auth::{self, User};
use crate::error::AppResult;
use crate::state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    needs_setup: bool,
    user: Option<User>,
}

#[tauri::command]
pub fn get_auth_status(state: State<'_, AppState>) -> AppResult<AuthStatus> {
    let needs_setup = auth::needs_setup(&*state.db()?)?;
    let user = state.session()?.clone();
    Ok(AuthStatus { needs_setup, user })
}

/// First-run only: creates the administrator and starts a session.
#[tauri::command]
pub async fn create_initial_admin(
    state: State<'_, AppState>,
    name: String,
    pin: String,
) -> AppResult<User> {
    let user = auth::create_initial_admin(&mut *state.db()?, &name, &pin)?;
    *state.session()? = Some(user.clone());
    Ok(user)
}

#[tauri::command]
pub fn list_login_users(state: State<'_, AppState>) -> AppResult<Vec<User>> {
    auth::list_active_users(&*state.db()?)
}

#[tauri::command]
pub async fn login(state: State<'_, AppState>, user_id: i64, pin: String) -> AppResult<User> {
    state.throttle()?.check(Instant::now())?;

    let result = auth::authenticate(&*state.db()?, user_id, &pin);
    let mut throttle = state.throttle()?;
    match result {
        Ok(user) => {
            throttle.record_success();
            drop(throttle);
            *state.session()? = Some(user.clone());
            Ok(user)
        }
        Err(err) => {
            throttle.record_failure(Instant::now());
            Err(err)
        }
    }
}

#[tauri::command]
pub fn logout(state: State<'_, AppState>) -> AppResult<()> {
    *state.session()? = None;
    Ok(())
}
