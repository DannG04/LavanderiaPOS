use std::time::Instant;

use serde::Deserialize;
use tauri::State;

use crate::auth::{self, Role};
use crate::cash;
use crate::error::{AppError, AppResult};
use crate::hardware::printer::{
    self, DrawerStatus, OrderTicketKind, PrintTicketResult, PrinterConfig,
};
use crate::hardware::scale::{self, ScaleConfig, ScaleReading, SerialPortInfo};
use crate::orders;
use crate::state::AppState;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenDrawerInput {
    pub supervisor_id: Option<i64>,
    pub supervisor_pin: Option<String>,
}

#[tauri::command]
pub fn get_printer_config(state: State<'_, AppState>) -> AppResult<PrinterConfig> {
    state.require_user()?;
    printer::load_config(&*state.db()?)
}

#[tauri::command]
pub fn update_printer_config(
    state: State<'_, AppState>,
    input: PrinterConfig,
) -> AppResult<PrinterConfig> {
    state.require_admin()?;
    printer::save_config(&mut *state.db()?, &input)
}

#[tauri::command]
pub async fn list_system_printers(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    state.require_admin()?;
    tauri::async_runtime::spawn_blocking(printer::list_installed_printers)
        .await
        .map_err(|err| AppError::Internal(format!("printer enumeration task failed: {err}")))?
}

#[tauri::command]
pub async fn print_order_ticket(
    state: State<'_, AppState>,
    order_id: i64,
    kind: OrderTicketKind,
    reprint: bool,
) -> AppResult<PrintTicketResult> {
    state.require_user()?;
    let (config, order) = {
        let conn = state.db()?;
        let config = printer::load_config(&conn)?;
        let order = orders::get(&conn, order_id)?;
        (config, order)
    };
    let mock = state.mock_printer();

    tauri::async_runtime::spawn_blocking(move || {
        printer::print_order_ticket(&config, &order, kind, reprint, &mock)
    })
    .await
    .map_err(|err| AppError::Internal(format!("print ticket task failed: {err}")))?
}

#[tauri::command]
pub async fn reprint_order_ticket_by_folio(
    state: State<'_, AppState>,
    folio: String,
    kind: OrderTicketKind,
) -> AppResult<PrintTicketResult> {
    state.require_user()?;
    let (config, order) = {
        let conn = state.db()?;
        let config = printer::load_config(&conn)?;
        let order = orders::get_by_folio(&conn, &folio)?;
        (config, order)
    };
    let mock = state.mock_printer();

    tauri::async_runtime::spawn_blocking(move || {
        printer::print_order_ticket(&config, &order, kind, true, &mock)
    })
    .await
    .map_err(|err| AppError::Internal(format!("reprint ticket task failed: {err}")))?
}

#[tauri::command]
pub async fn print_test_ticket(state: State<'_, AppState>) -> AppResult<PrintTicketResult> {
    state.require_admin()?;
    let config = {
        let conn = state.db()?;
        printer::load_config(&conn)?
    };
    let mock = state.mock_printer();

    tauri::async_runtime::spawn_blocking(move || printer::print_test_ticket(&config, &mock))
        .await
        .map_err(|err| AppError::Internal(format!("test print task failed: {err}")))?
}

/// Opens the cash drawer on demand.
///
/// Administrators (supervisors) can open the drawer directly. Cashiers must
/// supply valid active administrator credentials, which are checked against
/// `LoginThrottle` to prevent PIN brute-forcing.
#[tauri::command]
pub async fn open_cash_drawer(
    state: State<'_, AppState>,
    input: Option<OpenDrawerInput>,
) -> AppResult<DrawerStatus> {
    let user = state.require_user()?;
    let mut authorized_by: Option<i64> = None;
    if user.role != Role::Admin {
        let payload = input.unwrap_or_default();
        let supervisor_id = payload.supervisor_id.ok_or(AppError::Forbidden)?;
        let supervisor_pin = payload.supervisor_pin.ok_or(AppError::Forbidden)?;
        auth::validate_pin(&supervisor_pin)?;

        let now = Instant::now();
        {
            state.throttle()?.check(now)?;
        }

        let auth_result = {
            let conn = state.db()?;
            auth::authenticate_admin(&conn, supervisor_id, &supervisor_pin)
        };

        match auth_result {
            Ok(_) => {
                state.throttle()?.record_success();
                authorized_by = Some(supervisor_id);
            }
            Err(AppError::InvalidCredentials) => {
                let mut throttle = state.throttle()?;
                throttle.record_failure(now);
                throttle.check(now)?;
                return Err(AppError::InvalidCredentials);
            }
            Err(err) => return Err(err),
        }
    }

    let config = {
        let conn = state.db()?;
        printer::load_config(&conn)?
    };
    let mock = state.mock_printer();

    let status = tauri::async_runtime::spawn_blocking(move || printer::open_drawer(&config, &mock))
        .await
        .map_err(|err| AppError::Internal(format!("drawer open task failed: {err}")))??;

    if status.opened {
        let conn = state.db()?;
        let reason = if authorized_by.is_some() {
            "Apertura manual autorizada por supervisor"
        } else {
            "Apertura manual de cajón"
        };
        cash::record_drawer_open(&conn, user.id, authorized_by, reason)?;
    }

    Ok(status)
}

#[tauri::command]
pub fn get_scale_config(state: State<'_, AppState>) -> AppResult<ScaleConfig> {
    state.require_user()?;
    scale::load_config(&*state.db()?)
}

#[tauri::command]
pub fn update_scale_config(
    state: State<'_, AppState>,
    input: ScaleConfig,
) -> AppResult<ScaleConfig> {
    state.require_admin()?;
    scale::save_config(&mut *state.db()?, &input)
}

#[tauri::command]
pub async fn list_serial_ports(state: State<'_, AppState>) -> AppResult<Vec<SerialPortInfo>> {
    state.require_admin()?;
    tauri::async_runtime::spawn_blocking(scale::list_serial_ports)
        .await
        .map_err(|err| AppError::Internal(format!("serial port enumeration failed: {err}")))?
}

#[tauri::command]
pub async fn read_scale_weight(state: State<'_, AppState>) -> AppResult<ScaleReading> {
    state.require_user()?;
    let config = {
        let conn = state.db()?;
        scale::load_config(&conn)?
    };
    tauri::async_runtime::spawn_blocking(move || scale::read_weight(&config))
        .await
        .map_err(|err| AppError::Internal(format!("scale read task failed: {err}")))?
}
