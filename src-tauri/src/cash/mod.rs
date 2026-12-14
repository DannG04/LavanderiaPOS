//! Cash register sessions, movements, and daily closing (corte de caja) domain logic.
//!
//! All monetary values are integer cents (`i64`) and timestamps are ISO-8601 UTC.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const MAX_CASH_AMOUNT_CENTS: i64 = 100_000_000;
pub const REASON_MAX_LEN: usize = 200;
pub const NOTES_MAX_LEN: usize = 500;
pub const DEFAULT_CLOSINGS_LIMIT: i64 = 100;
pub const MAX_CLOSINGS_LIMIT: i64 = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CashMovementType {
    Opening,
    In,
    Out,
    DrawerOpen,
}

impl CashMovementType {
    fn parse(value: &str) -> AppResult<Self> {
        match value {
            "opening" => Ok(Self::Opening),
            "in" => Ok(Self::In),
            "out" => Ok(Self::Out),
            "drawer_open" => Ok(Self::DrawerOpen),
            other => Err(AppError::Internal(format!(
                "unknown cash movement type '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ManualMovementKind {
    In,
    Out,
}

impl ManualMovementKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::In => "in",
            Self::Out => "out",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashMovement {
    pub id: i64,
    pub movement_type: CashMovementType,
    pub amount_cents: i64,
    pub reason: String,
    pub created_by_name: String,
    pub authorized_by_name: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionSummary {
    pub opening_movement_id: i64,
    pub opened_at: String,
    pub opened_by_id: i64,
    pub opened_by_name: String,
    pub opening_cents: i64,
    pub cash_sales_cents: i64,
    pub card_sales_cents: i64,
    pub transfer_sales_cents: i64,
    pub cash_in_cents: i64,
    pub cash_out_cents: i64,
    pub expected_cents: i64,
    pub payment_count: i64,
    pub drawer_open_count: i64,
    pub movements: Vec<CashMovement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashClosing {
    pub id: i64,
    pub period_start_at: String,
    pub opening_cents: i64,
    pub cash_sales_cents: i64,
    pub card_sales_cents: i64,
    pub transfer_sales_cents: i64,
    pub cash_in_cents: i64,
    pub cash_out_cents: i64,
    pub expected_cents: i64,
    pub counted_cents: i64,
    pub difference_cents: i64,
    pub drawer_open_count: i64,
    pub notes: String,
    pub opened_by_id: i64,
    pub opened_by_name: String,
    pub closed_by_id: i64,
    pub closed_by_name: String,
    pub closed_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashClosingDetail {
    #[serde(flatten)]
    pub closing: CashClosing,
    pub movements: Vec<CashMovement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashRegisterState {
    pub is_open: bool,
    pub session: Option<OpenSessionSummary>,
    pub last_closing: Option<CashClosing>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCashRegisterInput {
    pub opening_cents: i64,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordCashMovementInput {
    pub kind: ManualMovementKind,
    pub amount_cents: i64,
    pub reason: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseCashRegisterInput {
    pub counted_cents: i64,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClosingTotals {
    pub expected_cents: i64,
    pub difference_cents: i64,
}

/// Computes expected cash in drawer and closing difference using exact integer cents.
///
/// `expected_cents = opening_cents + cash_sales_cents + cash_in_cents - cash_out_cents`
/// `difference_cents = counted_cents - expected_cents`
pub fn calculate_closing_totals(
    opening_cents: i64,
    cash_sales_cents: i64,
    cash_in_cents: i64,
    cash_out_cents: i64,
    counted_cents: i64,
) -> AppResult<ClosingTotals> {
    if opening_cents < 0
        || cash_sales_cents < 0
        || cash_in_cents < 0
        || cash_out_cents < 0
        || counted_cents < 0
    {
        return Err(AppError::Validation("cash amounts cannot be negative"));
    }

    let expected_cents = opening_cents
        .checked_add(cash_sales_cents)
        .and_then(|v| v.checked_add(cash_in_cents))
        .and_then(|v| v.checked_sub(cash_out_cents))
        .ok_or_else(|| AppError::Internal("cash closing total overflow".into()))?;
    let difference_cents = counted_cents
        .checked_sub(expected_cents)
        .ok_or_else(|| AppError::Internal("cash closing difference overflow".into()))?;

    Ok(ClosingTotals {
        expected_cents,
        difference_cents,
    })
}

struct OpenShiftRow {
    id: i64,
    amount_cents: i64,
    created_by: i64,
    created_by_name: String,
    created_at: String,
}

fn load_open_shift(conn: &Connection) -> AppResult<Option<OpenShiftRow>> {
    conn.query_row(
        "SELECT m.id, m.amount_cents, m.created_by, u.name, m.created_at
         FROM cash_movements m
         JOIN users u ON u.id = m.created_by
         WHERE m.type = 'opening' AND m.closing_id IS NULL
         ORDER BY m.id DESC
         LIMIT 1",
        [],
        |row| {
            Ok(OpenShiftRow {
                id: row.get(0)?,
                amount_cents: row.get(1)?,
                created_by: row.get(2)?,
                created_by_name: row.get(3)?,
                created_at: row.get(4)?,
            })
        },
    )
    .optional()
    .map_err(AppError::from)
}

pub fn is_open(conn: &Connection) -> AppResult<bool> {
    Ok(load_open_shift(conn)?.is_some())
}

pub fn require_open(conn: &Connection) -> AppResult<()> {
    if is_open(conn)? {
        Ok(())
    } else {
        Err(AppError::CashRegisterClosed)
    }
}

struct RawMovementRow {
    id: i64,
    movement_type: String,
    amount_cents: i64,
    reason: String,
    created_by_name: String,
    authorized_by_name: Option<String>,
    created_at: String,
}

fn map_movement_row(row: &Row<'_>) -> rusqlite::Result<RawMovementRow> {
    Ok(RawMovementRow {
        id: row.get(0)?,
        movement_type: row.get(1)?,
        amount_cents: row.get(2)?,
        reason: row.get(3)?,
        created_by_name: row.get(4)?,
        authorized_by_name: row.get(5)?,
        created_at: row.get(6)?,
    })
}

fn build_movement(raw: RawMovementRow) -> AppResult<CashMovement> {
    Ok(CashMovement {
        id: raw.id,
        movement_type: CashMovementType::parse(&raw.movement_type)?,
        amount_cents: raw.amount_cents,
        reason: raw.reason,
        created_by_name: raw.created_by_name,
        authorized_by_name: raw.authorized_by_name,
        created_at: raw.created_at,
    })
}

fn load_open_movements(conn: &Connection, shift: &OpenShiftRow) -> AppResult<Vec<CashMovement>> {
    let mut stmt = conn.prepare(
        "SELECT m.id,
                m.type,
                m.amount_cents,
                m.reason,
                u.name,
                auth.name,
                m.created_at
         FROM cash_movements m
         JOIN users u ON u.id = m.created_by
         LEFT JOIN users auth ON auth.id = m.authorized_by
         WHERE m.closing_id IS NULL
           AND (m.id = ?1 OR m.created_at >= ?2)
         ORDER BY m.created_at ASC, m.id ASC",
    )?;
    let rows = stmt.query_map(params![shift.id, shift.created_at], map_movement_row)?;
    rows.map(|r| build_movement(r?)).collect()
}

fn load_closing_movements(conn: &Connection, closing_id: i64) -> AppResult<Vec<CashMovement>> {
    let mut stmt = conn.prepare(
        "SELECT m.id,
                m.type,
                m.amount_cents,
                m.reason,
                u.name,
                auth.name,
                m.created_at
         FROM cash_movements m
         JOIN users u ON u.id = m.created_by
         LEFT JOIN users auth ON auth.id = m.authorized_by
         WHERE m.closing_id = ?1
         ORDER BY m.created_at ASC, m.id ASC",
    )?;
    let rows = stmt.query_map(params![closing_id], map_movement_row)?;
    rows.map(|r| build_movement(r?)).collect()
}

struct PaymentTotals {
    cash_cents: i64,
    card_cents: i64,
    transfer_cents: i64,
    payment_count: i64,
}

fn load_open_payment_totals(conn: &Connection, shift_start_at: &str) -> AppResult<PaymentTotals> {
    conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount_cents ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN method = 'card' THEN amount_cents ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN method = 'transfer' THEN amount_cents ELSE 0 END), 0),
                COUNT(*)
         FROM payments
         WHERE closing_id IS NULL AND created_at >= ?1",
        params![shift_start_at],
        |row| {
            Ok(PaymentTotals {
                cash_cents: row.get(0)?,
                card_cents: row.get(1)?,
                transfer_cents: row.get(2)?,
                payment_count: row.get(3)?,
            })
        },
    )
    .map_err(AppError::from)
}

fn build_open_session(conn: &Connection, shift: &OpenShiftRow) -> AppResult<OpenSessionSummary> {
    let movements = load_open_movements(conn, shift)?;
    let payments = load_open_payment_totals(conn, &shift.created_at)?;

    let mut cash_in_cents: i64 = 0;
    let mut cash_out_cents: i64 = 0;
    let mut drawer_open_count: i64 = 0;

    for mv in &movements {
        match mv.movement_type {
            CashMovementType::In => {
                cash_in_cents = cash_in_cents
                    .checked_add(mv.amount_cents)
                    .ok_or_else(|| AppError::Internal("cash_in overflow".into()))?;
            }
            CashMovementType::Out => {
                cash_out_cents = cash_out_cents
                    .checked_add(mv.amount_cents)
                    .ok_or_else(|| AppError::Internal("cash_out overflow".into()))?;
            }
            CashMovementType::DrawerOpen => {
                drawer_open_count += 1;
            }
            CashMovementType::Opening => {}
        }
    }

    let totals = calculate_closing_totals(
        shift.amount_cents,
        payments.cash_cents,
        cash_in_cents,
        cash_out_cents,
        0,
    )?;

    Ok(OpenSessionSummary {
        opening_movement_id: shift.id,
        opened_at: shift.created_at.clone(),
        opened_by_id: shift.created_by,
        opened_by_name: shift.created_by_name.clone(),
        opening_cents: shift.amount_cents,
        cash_sales_cents: payments.cash_cents,
        card_sales_cents: payments.card_cents,
        transfer_sales_cents: payments.transfer_cents,
        cash_in_cents,
        cash_out_cents,
        expected_cents: totals.expected_cents,
        payment_count: payments.payment_count,
        drawer_open_count,
        movements,
    })
}

const CLOSING_SELECT: &str = "
    SELECT c.id,
           c.period_start_at,
           c.opening_cents,
           c.cash_sales_cents,
           c.card_sales_cents,
           c.transfer_sales_cents,
           c.cash_in_cents,
           c.cash_out_cents,
           c.expected_cents,
           c.counted_cents,
           c.difference_cents,
           c.drawer_open_count,
           c.notes,
           c.opened_by,
           ou.name,
           c.closed_by,
           cu.name,
           c.closed_at
    FROM cash_closings c
    JOIN users ou ON ou.id = c.opened_by
    JOIN users cu ON cu.id = c.closed_by
";

fn map_closing_row(row: &Row<'_>) -> rusqlite::Result<CashClosing> {
    Ok(CashClosing {
        id: row.get(0)?,
        period_start_at: row.get(1)?,
        opening_cents: row.get(2)?,
        cash_sales_cents: row.get(3)?,
        card_sales_cents: row.get(4)?,
        transfer_sales_cents: row.get(5)?,
        cash_in_cents: row.get(6)?,
        cash_out_cents: row.get(7)?,
        expected_cents: row.get(8)?,
        counted_cents: row.get(9)?,
        difference_cents: row.get(10)?,
        drawer_open_count: row.get(11)?,
        notes: row.get(12)?,
        opened_by_id: row.get(13)?,
        opened_by_name: row.get(14)?,
        closed_by_id: row.get(15)?,
        closed_by_name: row.get(16)?,
        closed_at: row.get(17)?,
    })
}

fn load_latest_closing(conn: &Connection) -> AppResult<Option<CashClosing>> {
    let sql = format!("{CLOSING_SELECT} ORDER BY c.closed_at DESC, c.id DESC LIMIT 1");
    conn.query_row(&sql, [], map_closing_row)
        .optional()
        .map_err(AppError::from)
}

pub fn get_state(conn: &Connection) -> AppResult<CashRegisterState> {
    let shift = load_open_shift(conn)?;
    let last_closing = load_latest_closing(conn)?;
    match shift {
        Some(open) => {
            let session = build_open_session(conn, &open)?;
            Ok(CashRegisterState {
                is_open: true,
                session: Some(session),
                last_closing,
            })
        }
        None => Ok(CashRegisterState {
            is_open: false,
            session: None,
            last_closing,
        }),
    }
}

pub fn open_register(
    conn: &mut Connection,
    user_id: i64,
    input: &OpenCashRegisterInput,
) -> AppResult<CashRegisterState> {
    if input.opening_cents < 0 || input.opening_cents > MAX_CASH_AMOUNT_CENTS {
        return Err(AppError::Validation("invalid opening cash amount"));
    }
    let notes = input.notes.trim();
    if notes.chars().count() > REASON_MAX_LEN {
        return Err(AppError::Validation(
            "opening note must be at most 200 characters",
        ));
    }

    let tx = conn.transaction()?;
    if load_open_shift(&tx)?.is_some() {
        return Err(AppError::CashRegisterAlreadyOpen);
    }

    tx.execute(
        "INSERT INTO cash_movements (type, amount_cents, reason, created_by)
         VALUES ('opening', ?1, ?2, ?3)",
        params![input.opening_cents, notes, user_id],
    )?;
    tx.commit()?;

    get_state(conn)
}

pub fn record_movement(
    conn: &mut Connection,
    user_id: i64,
    input: &RecordCashMovementInput,
) -> AppResult<CashRegisterState> {
    if input.amount_cents <= 0 || input.amount_cents > MAX_CASH_AMOUNT_CENTS {
        return Err(AppError::Validation("movement amount must be positive"));
    }
    let reason = input.reason.trim();
    if reason.is_empty() || reason.chars().count() > REASON_MAX_LEN {
        return Err(AppError::Validation(
            "movement reason must be between 1 and 200 characters",
        ));
    }

    let tx = conn.transaction()?;
    require_open(&tx)?;

    tx.execute(
        "INSERT INTO cash_movements (type, amount_cents, reason, created_by)
         VALUES (?1, ?2, ?3, ?4)",
        params![input.kind.as_str(), input.amount_cents, reason, user_id],
    )?;
    tx.commit()?;

    get_state(conn)
}

/// Logs a manual cash drawer opening event for auditing.
pub fn record_drawer_open(
    conn: &Connection,
    user_id: i64,
    authorized_by: Option<i64>,
    reason: &str,
) -> AppResult<()> {
    let trimmed = reason.trim();
    let stored_reason = if trimmed.is_empty() {
        "Apertura manual de cajón"
    } else {
        trimmed
    };
    conn.execute(
        "INSERT INTO cash_movements (type, amount_cents, reason, created_by, authorized_by)
         VALUES ('drawer_open', 0, ?1, ?2, ?3)",
        params![stored_reason, user_id, authorized_by],
    )?;
    Ok(())
}

pub fn close_register(
    conn: &mut Connection,
    user_id: i64,
    input: &CloseCashRegisterInput,
) -> AppResult<CashClosingDetail> {
    if input.counted_cents < 0 || input.counted_cents > MAX_CASH_AMOUNT_CENTS {
        return Err(AppError::Validation("invalid counted cash amount"));
    }
    let notes = input.notes.trim();
    if notes.chars().count() > NOTES_MAX_LEN {
        return Err(AppError::Validation(
            "closing notes must be at most 500 characters",
        ));
    }

    let tx = conn.transaction()?;
    let shift = load_open_shift(&tx)?.ok_or(AppError::CashRegisterClosed)?;
    let session = build_open_session(&tx, &shift)?;
    let totals = calculate_closing_totals(
        session.opening_cents,
        session.cash_sales_cents,
        session.cash_in_cents,
        session.cash_out_cents,
        input.counted_cents,
    )?;

    tx.execute(
        "INSERT INTO cash_closings (
            period_start_at,
            opening_cents,
            cash_sales_cents,
            card_sales_cents,
            transfer_sales_cents,
            cash_in_cents,
            cash_out_cents,
            expected_cents,
            counted_cents,
            difference_cents,
            drawer_open_count,
            notes,
            opened_by,
            closed_by
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            session.opened_at,
            session.opening_cents,
            session.cash_sales_cents,
            session.card_sales_cents,
            session.transfer_sales_cents,
            session.cash_in_cents,
            session.cash_out_cents,
            totals.expected_cents,
            input.counted_cents,
            totals.difference_cents,
            session.drawer_open_count,
            notes,
            session.opened_by_id,
            user_id,
        ],
    )?;
    let closing_id = tx.last_insert_rowid();

    tx.execute(
        "UPDATE cash_movements
         SET closing_id = ?1
         WHERE closing_id IS NULL
           AND (id = ?2 OR created_at >= ?3)",
        params![closing_id, shift.id, shift.created_at],
    )?;
    tx.execute(
        "UPDATE payments
         SET closing_id = ?1
         WHERE closing_id IS NULL
           AND created_at >= ?2",
        params![closing_id, shift.created_at],
    )?;

    tx.commit()?;
    get_closing(conn, closing_id)
}

pub fn list_closings(conn: &Connection, limit: Option<i64>) -> AppResult<Vec<CashClosing>> {
    let effective_limit = limit
        .unwrap_or(DEFAULT_CLOSINGS_LIMIT)
        .clamp(1, MAX_CLOSINGS_LIMIT);
    let sql = format!("{CLOSING_SELECT} ORDER BY c.closed_at DESC, c.id DESC LIMIT ?1");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![effective_limit], map_closing_row)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

pub fn get_closing(conn: &Connection, id: i64) -> AppResult<CashClosingDetail> {
    let sql = format!("{CLOSING_SELECT} WHERE c.id = ?1");
    let closing = conn
        .query_row(&sql, params![id], map_closing_row)
        .optional()?
        .ok_or(AppError::NotFound)?;
    let movements = load_closing_movements(conn, id)?;
    Ok(CashClosingDetail { closing, movements })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::customers::{self, CustomerInput};
    use crate::db;
    use crate::error::AppError;
    use crate::orders::{self, CreateOrderInput, OrderItemInput, PaymentInput, PaymentMethod};
    use crate::services::{self, PricingType, ServiceInput};

    fn seed_users_and_catalog() -> (Connection, i64, i64, i64, i64) {
        let conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Ana Admin', 'hash', 'admin')",
            [],
        )
        .unwrap();
        let admin_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Luis Cajero', 'hash', 'cashier')",
            [],
        )
        .unwrap();
        let cashier_id = conn.last_insert_rowid();

        let customer = customers::create(
            &conn,
            &CustomerInput {
                name: "María López".into(),
                phone: "9512487599".into(),
                notes: String::new(),
            },
        )
        .unwrap();
        let service = services::create(
            &conn,
            &ServiceInput {
                name: "Lavado por kilo".into(),
                pricing_type: PricingType::Kg,
                price_cents: 3000,
            },
        )
        .unwrap();

        (conn, admin_id, cashier_id, customer.id, service.id)
    }

    #[test]
    fn calculates_expected_and_difference_in_integer_cents() {
        let exact = calculate_closing_totals(50_000, 120_000, 10_000, 25_000, 155_000).unwrap();
        assert_eq!(exact.expected_cents, 155_000);
        assert_eq!(exact.difference_cents, 0);

        let overage = calculate_closing_totals(50_000, 10_000, 0, 5_000, 57_500).unwrap();
        assert_eq!(overage.expected_cents, 55_000);
        assert_eq!(overage.difference_cents, 2_500);

        let shortage = calculate_closing_totals(0, 20_000, 0, 5_000, 12_000).unwrap();
        assert_eq!(shortage.expected_cents, 15_000);
        assert_eq!(shortage.difference_cents, -3_000);
    }

    #[test]
    fn starts_closed_and_enforces_open_lifecycle() {
        let (mut conn, admin_id, _, _, _) = seed_users_and_catalog();

        let initial = get_state(&conn).unwrap();
        assert!(!initial.is_open);
        assert!(initial.session.is_none());
        assert!(initial.last_closing.is_none());
        assert!(matches!(
            require_open(&conn),
            Err(AppError::CashRegisterClosed)
        ));

        // Reject negative opening amount
        assert!(matches!(
            open_register(
                &mut conn,
                admin_id,
                &OpenCashRegisterInput {
                    opening_cents: -100,
                    notes: String::new(),
                }
            ),
            Err(AppError::Validation(_))
        ));

        // Open with $500.00 float
        let opened = open_register(
            &mut conn,
            admin_id,
            &OpenCashRegisterInput {
                opening_cents: 50_000,
                notes: "Fondo matutino".into(),
            },
        )
        .unwrap();
        assert!(opened.is_open);
        let session = opened.session.as_ref().unwrap();
        assert_eq!(session.opening_cents, 50_000);
        assert_eq!(session.expected_cents, 50_000);
        assert_eq!(session.movements.len(), 1);
        assert_eq!(
            session.movements[0].movement_type,
            CashMovementType::Opening
        );
        assert_eq!(session.movements[0].reason, "Fondo matutino");

        // Second open while already open is rejected
        assert!(matches!(
            open_register(
                &mut conn,
                admin_id,
                &OpenCashRegisterInput {
                    opening_cents: 10_000,
                    notes: String::new(),
                }
            ),
            Err(AppError::CashRegisterAlreadyOpen)
        ));
    }

    #[test]
    fn records_movements_drawer_opens_and_closes_with_exact_snapshot() {
        let (mut conn, admin_id, cashier_id, customer_id, service_id) = seed_users_and_catalog();

        // Recording movement while closed fails
        assert!(matches!(
            record_movement(
                &mut conn,
                cashier_id,
                &RecordCashMovementInput {
                    kind: ManualMovementKind::Out,
                    amount_cents: 5_000,
                    reason: "Detergente".into(),
                }
            ),
            Err(AppError::CashRegisterClosed)
        ));

        open_register(
            &mut conn,
            cashier_id,
            &OpenCashRegisterInput {
                opening_cents: 50_000,
                notes: String::new(),
            },
        )
        .unwrap();

        // Validation: empty reason or zero amount rejected
        assert!(matches!(
            record_movement(
                &mut conn,
                cashier_id,
                &RecordCashMovementInput {
                    kind: ManualMovementKind::In,
                    amount_cents: 0,
                    reason: "Cambio".into(),
                }
            ),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            record_movement(
                &mut conn,
                cashier_id,
                &RecordCashMovementInput {
                    kind: ManualMovementKind::Out,
                    amount_cents: 5_000,
                    reason: "   ".into(),
                }
            ),
            Err(AppError::Validation(_))
        ));

        // Payments across cash, card, and transfer
        let o1 = orders::create(
            &mut conn,
            cashier_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id,
                    quantity_or_grams: 4_000, // 12000
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 7_000,
                }),
            },
        )
        .unwrap();
        orders::add_payment(
            &mut conn,
            o1.summary.id,
            cashier_id,
            &PaymentInput {
                method: PaymentMethod::Card,
                amount_cents: 5_000,
            },
        )
        .unwrap();
        orders::create(
            &mut conn,
            cashier_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id,
                    quantity_or_grams: 2_000, // 6000
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Transfer,
                    amount_cents: 6_000,
                }),
            },
        )
        .unwrap();

        // Cash in + cash out + manual drawer open
        record_movement(
            &mut conn,
            cashier_id,
            &RecordCashMovementInput {
                kind: ManualMovementKind::In,
                amount_cents: 10_000,
                reason: "Sencillo de cambio".into(),
            },
        )
        .unwrap();
        record_movement(
            &mut conn,
            cashier_id,
            &RecordCashMovementInput {
                kind: ManualMovementKind::Out,
                amount_cents: 8_500,
                reason: "Compra de suavizante".into(),
            },
        )
        .unwrap();
        record_drawer_open(&conn, cashier_id, Some(admin_id), "Cambio solicitado").unwrap();

        let state = get_state(&conn).unwrap();
        let session = state.session.as_ref().unwrap();
        assert_eq!(session.opening_cents, 50_000);
        assert_eq!(session.cash_sales_cents, 7_000);
        assert_eq!(session.card_sales_cents, 5_000);
        assert_eq!(session.transfer_sales_cents, 6_000);
        assert_eq!(session.cash_in_cents, 10_000);
        assert_eq!(session.cash_out_cents, 8_500);
        assert_eq!(session.expected_cents, 58_500);
        assert_eq!(session.payment_count, 3);
        assert_eq!(session.drawer_open_count, 1);

        // Close with $580.00 counted -> -$5.00 shortage
        let detail = close_register(
            &mut conn,
            cashier_id,
            &CloseCashRegisterInput {
                counted_cents: 58_000,
                notes: "Faltan 5 pesos en monedas".into(),
            },
        )
        .unwrap();
        assert_eq!(detail.closing.expected_cents, 58_500);
        assert_eq!(detail.closing.counted_cents, 58_000);
        assert_eq!(detail.closing.difference_cents, -500);
        assert_eq!(detail.closing.card_sales_cents, 5_000);
        assert_eq!(detail.closing.transfer_sales_cents, 6_000);
        assert_eq!(detail.closing.drawer_open_count, 1);
        assert_eq!(detail.closing.opened_by_name, "Luis Cajero");
        assert_eq!(detail.closing.closed_by_name, "Luis Cajero");
        assert_eq!(detail.movements.len(), 4);
        assert_eq!(
            detail.movements[3].authorized_by_name.as_deref(),
            Some("Ana Admin")
        );

        // Register is now closed with last_closing populated
        let after = get_state(&conn).unwrap();
        assert!(!after.is_open);
        assert!(after.session.is_none());
        assert_eq!(after.last_closing.as_ref().unwrap().id, detail.closing.id);

        // Closing again while closed fails
        assert!(matches!(
            close_register(
                &mut conn,
                cashier_id,
                &CloseCashRegisterInput {
                    counted_cents: 0,
                    notes: String::new(),
                }
            ),
            Err(AppError::CashRegisterClosed)
        ));
    }

    #[test]
    fn isolates_consecutive_shifts_and_ignores_legacy_payments() {
        let (mut conn, admin_id, _, customer_id, service_id) = seed_users_and_catalog();

        // Simulate a legacy pre-migration payment timestamped earlier
        conn.execute(
            "INSERT INTO orders (folio, customer_id, status, total_cents, created_by, created_at)
             VALUES ('ORD-9999', ?1, 'received', 5000, ?2, '2025-01-01T10:00:00.000Z')",
            [customer_id, admin_id],
        )
        .unwrap();
        let legacy_order_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO payments (order_id, method, amount_cents, created_by, created_at)
             VALUES (?1, 'cash', 5000, ?2, '2025-01-01T10:00:00.000Z')",
            [legacy_order_id, admin_id],
        )
        .unwrap();

        // Shift 1
        open_register(
            &mut conn,
            admin_id,
            &OpenCashRegisterInput {
                opening_cents: 20_000,
                notes: String::new(),
            },
        )
        .unwrap();
        orders::create(
            &mut conn,
            admin_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id,
                    quantity_or_grams: 1_000, // 3000
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 3_000,
                }),
            },
        )
        .unwrap();
        let c1 = close_register(
            &mut conn,
            admin_id,
            &CloseCashRegisterInput {
                counted_cents: 23_000,
                notes: String::new(),
            },
        )
        .unwrap();
        assert_eq!(c1.closing.cash_sales_cents, 3_000);
        assert_eq!(c1.closing.expected_cents, 23_000);
        assert_eq!(c1.closing.difference_cents, 0);

        // Shift 2 immediately after must start completely clean
        open_register(
            &mut conn,
            admin_id,
            &OpenCashRegisterInput {
                opening_cents: 0,
                notes: String::new(),
            },
        )
        .unwrap();
        let s2 = get_state(&conn).unwrap();
        let session2 = s2.session.as_ref().unwrap();
        assert_eq!(session2.cash_sales_cents, 0);
        assert_eq!(session2.expected_cents, 0);
        assert_eq!(session2.movements.len(), 1);

        let c2 = close_register(
            &mut conn,
            admin_id,
            &CloseCashRegisterInput {
                counted_cents: 0,
                notes: String::new(),
            },
        )
        .unwrap();

        let history = list_closings(&conn, None).unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].id, c2.closing.id);
        assert_eq!(history[1].id, c1.closing.id);

        let loaded = get_closing(&conn, c1.closing.id).unwrap();
        assert_eq!(loaded.closing.id, c1.closing.id);
        assert!(matches!(get_closing(&conn, 99999), Err(AppError::NotFound)));
    }
}
