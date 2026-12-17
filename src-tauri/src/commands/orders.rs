use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::hardware::printer::{self, DrawerStatus};
use crate::orders::{
    self, CreateOrderInput, OrderDetail, OrderStatus, OrderSummary, PaymentInput, PaymentMethod,
    UpdateOrderInput,
};
use crate::state::AppState;

/// Order detail returned by payment-bearing commands, plus optional cash drawer status.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderActionResult {
    #[serde(flatten)]
    pub order: OrderDetail,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawer: Option<DrawerStatus>,
}

#[tauri::command]
pub fn list_orders(
    state: State<'_, AppState>,
    query: Option<String>,
    status: Option<OrderStatus>,
    only_with_balance: Option<bool>,
) -> AppResult<Vec<OrderSummary>> {
    state.require_user()?;
    orders::list(
        &*state.db()?,
        query.as_deref(),
        status,
        only_with_balance.unwrap_or(false),
    )
}

#[tauri::command]
pub fn get_order(state: State<'_, AppState>, id: i64) -> AppResult<OrderDetail> {
    state.require_user()?;
    orders::get(&*state.db()?, id)
}

#[tauri::command]
pub async fn create_order(
    state: State<'_, AppState>,
    input: CreateOrderInput,
) -> AppResult<OrderActionResult> {
    let user = state.require_user()?;
    let cash_paid = input
        .initial_payment
        .as_ref()
        .is_some_and(|payment| payment.method == PaymentMethod::Cash);

    let (order, printer_config) = {
        let mut conn = state.db()?;
        let order = orders::create(&mut conn, user.id, &input)?;
        let config = if cash_paid {
            Some(printer::load_config(&conn)?)
        } else {
            None
        };
        (order, config)
    };

    let drawer = match printer_config {
        Some(config) => {
            let mock = state.mock_printer();
            tauri::async_runtime::spawn_blocking(move || {
                printer::try_open_drawer_for_cash_payment(&config, &mock)
            })
            .await
            .map_err(|err| AppError::Internal(format!("drawer task failed: {err}")))?
        }
        None => None,
    };

    Ok(OrderActionResult { order, drawer })
}

#[tauri::command]
pub fn update_order(
    state: State<'_, AppState>,
    id: i64,
    input: UpdateOrderInput,
) -> AppResult<OrderDetail> {
    state.require_user()?;
    let mut conn = state.db()?;
    orders::update(&mut conn, id, &input)
}

#[tauri::command]
pub fn update_order_status(
    state: State<'_, AppState>,
    id: i64,
    status: OrderStatus,
    allow_unpaid: Option<bool>,
) -> AppResult<OrderDetail> {
    state.require_user()?;
    orders::update_status(&*state.db()?, id, status, allow_unpaid.unwrap_or(false))
}

#[tauri::command]
pub async fn add_order_payment(
    state: State<'_, AppState>,
    id: i64,
    input: PaymentInput,
) -> AppResult<OrderActionResult> {
    let user = state.require_user()?;
    let cash_paid = input.method == PaymentMethod::Cash;

    let (order, printer_config) = {
        let mut conn = state.db()?;
        let order = orders::add_payment(&mut conn, id, user.id, &input)?;
        let config = if cash_paid {
            Some(printer::load_config(&conn)?)
        } else {
            None
        };
        (order, config)
    };

    let drawer = match printer_config {
        Some(config) => {
            let mock = state.mock_printer();
            tauri::async_runtime::spawn_blocking(move || {
                printer::try_open_drawer_for_cash_payment(&config, &mock)
            })
            .await
            .map_err(|err| AppError::Internal(format!("drawer task failed: {err}")))?
        }
        None => None,
    };

    Ok(OrderActionResult { order, drawer })
}
