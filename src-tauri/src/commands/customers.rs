use tauri::State;

use crate::customers::{self, Customer, CustomerInput};
use crate::error::AppResult;
use crate::state::AppState;

#[tauri::command]
pub fn list_customers(
    state: State<'_, AppState>,
    query: Option<String>,
    include_inactive: Option<bool>,
) -> AppResult<Vec<Customer>> {
    state.require_user()?;
    customers::list(
        &*state.db()?,
        query.as_deref(),
        include_inactive.unwrap_or(false),
    )
}

#[tauri::command]
pub fn create_customer(state: State<'_, AppState>, input: CustomerInput) -> AppResult<Customer> {
    state.require_user()?;
    customers::create(&*state.db()?, &input)
}

#[tauri::command]
pub fn update_customer(
    state: State<'_, AppState>,
    id: i64,
    input: CustomerInput,
) -> AppResult<Customer> {
    state.require_user()?;
    customers::update(&*state.db()?, id, &input)
}

#[tauri::command]
pub fn set_customer_active(
    state: State<'_, AppState>,
    id: i64,
    active: bool,
) -> AppResult<Customer> {
    state.require_user()?;
    customers::set_active(&*state.db()?, id, active)
}
