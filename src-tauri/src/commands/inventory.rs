use tauri::State;

use crate::error::AppResult;
use crate::inventory::{self, DisposeStorageInput, InventoryOverview, UpdateStorageInput};
use crate::state::AppState;

#[tauri::command]
pub fn list_inventory(
    state: State<'_, AppState>,
    query: Option<String>,
) -> AppResult<InventoryOverview> {
    state.require_user()?;
    inventory::list_inventory(&*state.db()?, query.as_deref())
}

#[tauri::command]
pub fn update_order_storage(
    state: State<'_, AppState>,
    order_id: i64,
    input: UpdateStorageInput,
) -> AppResult<()> {
    state.require_user()?;
    inventory::update_storage(&*state.db()?, order_id, &input)
}

#[tauri::command]
pub fn dispose_unclaimed_order(
    state: State<'_, AppState>,
    order_id: i64,
    input: DisposeStorageInput,
) -> AppResult<()> {
    let admin = state.require_admin()?;
    inventory::dispose_order(&*state.db()?, order_id, admin.id, &input)
}

#[tauri::command]
pub fn restore_unclaimed_order(state: State<'_, AppState>, order_id: i64) -> AppResult<()> {
    state.require_admin()?;
    inventory::restore_order(&*state.db()?, order_id)
}

#[tauri::command]
pub fn update_unclaimed_threshold(state: State<'_, AppState>, days: u16) -> AppResult<u16> {
    state.require_admin()?;
    inventory::save_threshold_days(&*state.db()?, days)
}
