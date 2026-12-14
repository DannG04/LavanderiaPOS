use tauri::State;

use crate::error::{AppError, AppResult};
use crate::hardware::printer::{self, PrintTicketResult};
use crate::reports::{self, ReportsSnapshot};
use crate::state::AppState;

#[tauri::command]
pub fn get_reports(
    state: State<'_, AppState>,
    from_date: String,
    to_date: String,
) -> AppResult<ReportsSnapshot> {
    state.require_user()?;
    reports::get_reports(&*state.db()?, &from_date, &to_date)
}

#[tauri::command]
pub async fn print_sales_report(
    state: State<'_, AppState>,
    from_date: String,
    to_date: String,
) -> AppResult<PrintTicketResult> {
    state.require_user()?;
    let (config, snapshot) = {
        let conn = state.db()?;
        let config = printer::load_config(&conn)?;
        let snapshot = reports::get_reports(&conn, &from_date, &to_date)?;
        (config, snapshot)
    };
    let mock = state.mock_printer();

    tauri::async_runtime::spawn_blocking(move || {
        printer::print_sales_report(&config, &snapshot, &mock)
    })
    .await
    .map_err(|err| AppError::Internal(format!("print report task failed: {err}")))?
}
