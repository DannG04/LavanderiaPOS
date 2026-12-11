use tauri::State;

use crate::error::AppResult;
use crate::services::{self, Service, ServiceInput};
use crate::state::AppState;

#[tauri::command]
pub fn list_services(
    state: State<'_, AppState>,
    include_inactive: Option<bool>,
) -> AppResult<Vec<Service>> {
    state.require_user()?;
    services::list(&*state.db()?, include_inactive.unwrap_or(false))
}

#[tauri::command]
pub fn create_service(state: State<'_, AppState>, input: ServiceInput) -> AppResult<Service> {
    state.require_admin()?;
    services::create(&*state.db()?, &input)
}

#[tauri::command]
pub fn update_service(
    state: State<'_, AppState>,
    id: i64,
    input: ServiceInput,
) -> AppResult<Service> {
    state.require_admin()?;
    services::update(&*state.db()?, id, &input)
}

#[tauri::command]
pub fn set_service_active(state: State<'_, AppState>, id: i64, active: bool) -> AppResult<Service> {
    state.require_admin()?;
    services::set_active(&*state.db()?, id, active)
}
