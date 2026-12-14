use tauri::State;

use crate::auth::Role;
use crate::cash::{
    self, CashClosing, CashClosingDetail, CashRegisterState, CloseCashRegisterInput,
    OpenCashRegisterInput, RecordCashMovementInput,
};
use crate::error::{AppError, AppResult};
use crate::hardware::printer::{self, PrintTicketResult};
use crate::state::AppState;

#[tauri::command]
pub fn get_cash_register_state(state: State<'_, AppState>) -> AppResult<CashRegisterState> {
    state.require_user()?;
    cash::get_state(&*state.db()?)
}

#[tauri::command]
pub fn open_cash_register(
    state: State<'_, AppState>,
    input: OpenCashRegisterInput,
) -> AppResult<CashRegisterState> {
    let user = state.require_user()?;
    cash::open_register(&mut *state.db()?, user.id, &input)
}

#[tauri::command]
pub fn record_cash_movement(
    state: State<'_, AppState>,
    input: RecordCashMovementInput,
) -> AppResult<CashRegisterState> {
    let user = state.require_user()?;
    cash::record_movement(&mut *state.db()?, user.id, &input)
}

#[tauri::command]
pub fn close_cash_register(
    state: State<'_, AppState>,
    input: CloseCashRegisterInput,
) -> AppResult<CashClosingDetail> {
    let user = state.require_user()?;
    cash::close_register(&mut *state.db()?, user.id, &input)
}

#[tauri::command]
pub fn list_cash_closings(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> AppResult<Vec<CashClosing>> {
    state.require_admin()?;
    cash::list_closings(&*state.db()?, limit)
}

#[tauri::command]
pub fn get_cash_closing(state: State<'_, AppState>, id: i64) -> AppResult<CashClosingDetail> {
    let user = state.require_user()?;
    let detail = cash::get_closing(&*state.db()?, id)?;
    if user.role != Role::Admin && detail.closing.closed_by_id != user.id {
        return Err(AppError::Forbidden);
    }
    Ok(detail)
}

#[tauri::command]
pub async fn print_cash_closing(
    state: State<'_, AppState>,
    id: i64,
    reprint: bool,
) -> AppResult<PrintTicketResult> {
    let user = state.require_user()?;
    let (config, detail) = {
        let conn = state.db()?;
        let detail = cash::get_closing(&conn, id)?;
        if user.role != Role::Admin && detail.closing.closed_by_id != user.id {
            return Err(AppError::Forbidden);
        }
        let config = printer::load_config(&conn)?;
        (config, detail)
    };
    let mock = state.mock_printer();

    tauri::async_runtime::spawn_blocking(move || {
        printer::print_cash_closing(&config, &detail, reprint, &mock)
    })
    .await
    .map_err(|err| AppError::Internal(format!("print cash closing task failed: {err}")))?
}
