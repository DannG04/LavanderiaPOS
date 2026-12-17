//! Laundry orders, line items, and payments domain logic.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::services::PricingType;

pub const NOTES_MAX_LEN: usize = 500;
pub const DUE_AT_MAX_LEN: usize = 40;
pub const MAX_ORDER_ITEMS: usize = 100;
pub const MAX_WEIGHT_GRAMS: i64 = 1_000_000;
pub const MAX_PIECE_QUANTITY: i64 = 10_000;
pub const MAX_ORDER_TOTAL_CENTS: i64 = 100_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderStatus {
    Received,
    InProgress,
    Ready,
    Delivered,
}

impl OrderStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Received => "received",
            Self::InProgress => "in_progress",
            Self::Ready => "ready",
            Self::Delivered => "delivered",
        }
    }

    fn parse(value: &str) -> AppResult<Self> {
        match value {
            "received" => Ok(Self::Received),
            "in_progress" => Ok(Self::InProgress),
            "ready" => Ok(Self::Ready),
            "delivered" => Ok(Self::Delivered),
            other => Err(AppError::Internal(format!(
                "unknown order status '{other}'"
            ))),
        }
    }

    fn can_transition_to(self, next: Self) -> bool {
        matches!(
            (self, next),
            (Self::Received, Self::InProgress)
                | (Self::InProgress, Self::Ready)
                | (Self::Ready, Self::Delivered)
        )
    }

    fn is_editable(self) -> bool {
        matches!(self, Self::Received | Self::InProgress)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaymentMethod {
    Cash,
    Card,
    Transfer,
}

impl PaymentMethod {
    fn as_str(self) -> &'static str {
        match self {
            Self::Cash => "cash",
            Self::Card => "card",
            Self::Transfer => "transfer",
        }
    }

    fn parse(value: &str) -> AppResult<Self> {
        match value {
            "cash" => Ok(Self::Cash),
            "card" => Ok(Self::Card),
            "transfer" => Ok(Self::Transfer),
            other => Err(AppError::Internal(format!(
                "unknown payment method '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderSummary {
    pub id: i64,
    pub folio: String,
    pub customer_id: i64,
    pub customer_name: String,
    pub customer_phone: String,
    pub status: OrderStatus,
    pub total_cents: i64,
    pub paid_cents: i64,
    pub balance_cents: i64,
    pub item_count: i64,
    pub due_at: Option<String>,
    pub notes: String,
    pub created_by_name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderItem {
    pub id: i64,
    pub service_id: i64,
    pub service_name: String,
    pub pricing_type: PricingType,
    pub quantity_or_grams: i64,
    pub unit_price_cents: i64,
    pub subtotal_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Payment {
    pub id: i64,
    pub method: PaymentMethod,
    pub amount_cents: i64,
    pub created_by_name: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderDetail {
    #[serde(flatten)]
    pub summary: OrderSummary,
    pub items: Vec<OrderItem>,
    pub payments: Vec<Payment>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderItemInput {
    pub service_id: i64,
    pub quantity_or_grams: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInput {
    pub method: PaymentMethod,
    pub amount_cents: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrderInput {
    pub customer_id: i64,
    pub items: Vec<OrderItemInput>,
    #[serde(default)]
    pub due_at: Option<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub initial_payment: Option<PaymentInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrderInput {
    pub customer_id: i64,
    pub items: Vec<OrderItemInput>,
    #[serde(default)]
    pub due_at: Option<String>,
    #[serde(default)]
    pub notes: String,
}

/// Computes a line item subtotal in integer cents using exact integer math.
///
/// - `Piece`: `unit_price_cents * quantity`
/// - `Kg`: half-up rounded `(unit_price_cents * grams + 500) / 1000`, at least 1 cent
///   for valid positive inputs.
pub fn calculate_item_subtotal_cents(
    pricing_type: PricingType,
    quantity_or_grams: i64,
    unit_price_cents: i64,
) -> AppResult<i64> {
    if unit_price_cents <= 0 {
        return Err(AppError::Validation("unit price must be positive"));
    }
    let max_qty = match pricing_type {
        PricingType::Kg => MAX_WEIGHT_GRAMS,
        PricingType::Piece => MAX_PIECE_QUANTITY,
    };
    if quantity_or_grams <= 0 || quantity_or_grams > max_qty {
        return Err(AppError::Validation("invalid item quantity or weight"));
    }

    let qty = i128::from(quantity_or_grams);
    let price = i128::from(unit_price_cents);
    let subtotal_i128 = match pricing_type {
        PricingType::Piece => price * qty,
        PricingType::Kg => ((price * qty) + 500) / 1000,
    };
    let clamped = subtotal_i128.max(1);
    let subtotal = i64::try_from(clamped)
        .map_err(|_| AppError::Validation("item subtotal exceeds maximum allowed"))?;
    if subtotal > MAX_ORDER_TOTAL_CENTS {
        return Err(AppError::Validation(
            "item subtotal exceeds maximum allowed",
        ));
    }
    Ok(subtotal)
}

fn escape_like(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len() + 2);
    escaped.push('%');
    for ch in value.chars() {
        match ch {
            '%' | '_' | '\\' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped.push('%');
    escaped
}

struct RawSummaryRow {
    id: i64,
    folio: String,
    customer_id: i64,
    customer_name: String,
    customer_phone: String,
    status: String,
    total_cents: i64,
    paid_cents: i64,
    item_count: i64,
    due_at: Option<String>,
    notes: String,
    created_by_name: String,
    created_at: String,
    updated_at: String,
}

fn map_summary_row(row: &Row<'_>) -> rusqlite::Result<RawSummaryRow> {
    Ok(RawSummaryRow {
        id: row.get(0)?,
        folio: row.get(1)?,
        customer_id: row.get(2)?,
        customer_name: row.get(3)?,
        customer_phone: row.get(4)?,
        status: row.get(5)?,
        total_cents: row.get(6)?,
        paid_cents: row.get(7)?,
        item_count: row.get(8)?,
        due_at: row.get(9)?,
        notes: row.get(10)?,
        created_by_name: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn build_summary(raw: RawSummaryRow) -> AppResult<OrderSummary> {
    let balance_cents = raw.total_cents.saturating_sub(raw.paid_cents).max(0);
    Ok(OrderSummary {
        id: raw.id,
        folio: raw.folio,
        customer_id: raw.customer_id,
        customer_name: raw.customer_name,
        customer_phone: raw.customer_phone,
        status: OrderStatus::parse(&raw.status)?,
        total_cents: raw.total_cents,
        paid_cents: raw.paid_cents,
        balance_cents,
        item_count: raw.item_count,
        due_at: raw.due_at,
        notes: raw.notes,
        created_by_name: raw.created_by_name,
        created_at: raw.created_at,
        updated_at: raw.updated_at,
    })
}

const SUMMARY_SELECT: &str = "
    SELECT o.id,
           o.folio,
           o.customer_id,
           c.name,
           c.phone,
           o.status,
           o.total_cents,
           COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.order_id = o.id), 0),
           (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id),
           o.due_at,
           o.notes,
           u.name,
           o.created_at,
           o.updated_at
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN users u ON u.id = o.created_by
";

pub fn list(
    conn: &Connection,
    query: Option<&str>,
    status: Option<OrderStatus>,
    only_with_balance: bool,
) -> AppResult<Vec<OrderSummary>> {
    let trimmed = query.map(str::trim).filter(|q| !q.is_empty());
    let pattern = trimmed.map(escape_like);
    let status_str = status.map(OrderStatus::as_str);

    let sql = format!(
        "{SUMMARY_SELECT}
         WHERE (?1 IS NULL OR o.status = ?1)
           AND (?2 IS NULL
                OR o.folio LIKE ?2 ESCAPE '\\'
                OR c.name LIKE ?2 ESCAPE '\\'
                OR c.phone LIKE ?2 ESCAPE '\\')
           AND (?3 = 0
                OR (o.total_cents > COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.order_id = o.id), 0)
                    AND NOT EXISTS (
                        SELECT 1 FROM order_storage os
                        WHERE os.order_id = o.id AND os.disposition != 'stored'
                    )))
         ORDER BY o.created_at DESC, o.id DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        params![status_str, pattern, i64::from(only_with_balance)],
        map_summary_row,
    )?;
    rows.map(|row| build_summary(row?)).collect()
}

fn load_summary(conn: &Connection, id: i64) -> AppResult<OrderSummary> {
    let sql = format!("{SUMMARY_SELECT} WHERE o.id = ?1");
    let raw = conn
        .query_row(&sql, params![id], map_summary_row)
        .optional()?
        .ok_or(AppError::NotFound)?;
    build_summary(raw)
}

fn load_items(conn: &Connection, order_id: i64) -> AppResult<Vec<OrderItem>> {
    let mut stmt = conn.prepare(
        "SELECT id, service_id, service_name, pricing_type, quantity_or_grams, unit_price_cents, subtotal_cents
         FROM order_items
         WHERE order_id = ?1
         ORDER BY id",
    )?;
    let rows = stmt.query_map(params![order_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, i64>(4)?,
            row.get::<_, i64>(5)?,
            row.get::<_, i64>(6)?,
        ))
    })?;
    rows.map(|row| {
        let (
            id,
            service_id,
            service_name,
            pricing_type,
            quantity_or_grams,
            unit_price_cents,
            subtotal_cents,
        ) = row?;
        Ok(OrderItem {
            id,
            service_id,
            service_name,
            pricing_type: PricingType::parse(&pricing_type)?,
            quantity_or_grams,
            unit_price_cents,
            subtotal_cents,
        })
    })
    .collect()
}

fn load_payments(conn: &Connection, order_id: i64) -> AppResult<Vec<Payment>> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.method, p.amount_cents, u.name, p.created_at
         FROM payments p
         JOIN users u ON u.id = p.created_by
         WHERE p.order_id = ?1
         ORDER BY p.created_at, p.id",
    )?;
    let rows = stmt.query_map(params![order_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    rows.map(|row| {
        let (id, method, amount_cents, created_by_name, created_at) = row?;
        Ok(Payment {
            id,
            method: PaymentMethod::parse(&method)?,
            amount_cents,
            created_by_name,
            created_at,
        })
    })
    .collect()
}

pub fn get(conn: &Connection, id: i64) -> AppResult<OrderDetail> {
    let summary = load_summary(conn, id)?;
    let items = load_items(conn, id)?;
    let payments = load_payments(conn, id)?;
    Ok(OrderDetail {
        summary,
        items,
        payments,
    })
}

/// Normalizes a user-entered folio (`ord-0001`, `ORD-0001`, or numeric `1`)
/// into the canonical `ORD-NNNN` format for lookup.
pub fn normalize_folio_lookup(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 32 {
        return Err(AppError::Validation("folio is required"));
    }
    if trimmed.bytes().all(|b| b.is_ascii_digit()) {
        let num: i64 = trimmed
            .parse()
            .map_err(|_| AppError::Validation("invalid folio"))?;
        if num <= 0 {
            return Err(AppError::Validation("invalid folio"));
        }
        return Ok(format!("ORD-{num:04}"));
    }
    Ok(trimmed.to_ascii_uppercase())
}

pub fn get_by_folio(conn: &Connection, folio: &str) -> AppResult<OrderDetail> {
    let normalized = normalize_folio_lookup(folio)?;
    let order_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM orders WHERE folio = ?1 COLLATE NOCASE",
            params![normalized],
            |row| row.get(0),
        )
        .optional()?;
    let id = order_id.ok_or(AppError::NotFound)?;
    get(conn, id)
}

struct PreparedItem {
    service_id: i64,
    service_name: String,
    pricing_type: PricingType,
    quantity_or_grams: i64,
    unit_price_cents: i64,
    subtotal_cents: i64,
}

pub fn create(
    conn: &mut Connection,
    created_by: i64,
    input: &CreateOrderInput,
) -> AppResult<OrderDetail> {
    if input.items.is_empty() || input.items.len() > MAX_ORDER_ITEMS {
        return Err(AppError::Validation(
            "order must contain between 1 and 100 items",
        ));
    }

    let notes = input.notes.trim();
    if notes.chars().count() > NOTES_MAX_LEN {
        return Err(AppError::Validation("notes must be at most 500 characters"));
    }

    let due_at = input
        .due_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(due) = due_at
        && due.chars().count() > DUE_AT_MAX_LEN
    {
        return Err(AppError::Validation("invalid due date"));
    }

    if let Some(payment) = &input.initial_payment
        && payment.amount_cents <= 0
    {
        return Err(AppError::Validation("payment amount must be positive"));
    }

    let tx = conn.transaction()?;

    if input.initial_payment.is_some() {
        crate::cash::require_open(&tx)?;
    }

    let customer_active: Option<i64> = tx
        .query_row(
            "SELECT active FROM customers WHERE id = ?1",
            params![input.customer_id],
            |row| row.get(0),
        )
        .optional()?;
    if customer_active != Some(1) {
        return Err(AppError::Validation("customer must exist and be active"));
    }

    let mut prepared_items = Vec::with_capacity(input.items.len());
    let mut total_cents: i64 = 0;

    for item in &input.items {
        let service_row: Option<(String, String, i64, i64)> = tx
            .query_row(
                "SELECT name, pricing_type, price_cents, active FROM services WHERE id = ?1",
                params![item.service_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?;
        let (service_name, pricing_type_raw, unit_price_cents, active) =
            service_row.ok_or(AppError::Validation("service must exist and be active"))?;
        if active == 0 {
            return Err(AppError::Validation("service must exist and be active"));
        }
        let pricing_type = PricingType::parse(&pricing_type_raw)?;
        let subtotal_cents =
            calculate_item_subtotal_cents(pricing_type, item.quantity_or_grams, unit_price_cents)?;

        total_cents = total_cents
            .checked_add(subtotal_cents)
            .filter(|&sum| sum <= MAX_ORDER_TOTAL_CENTS)
            .ok_or(AppError::Validation("order total exceeds maximum allowed"))?;

        prepared_items.push(PreparedItem {
            service_id: item.service_id,
            service_name,
            pricing_type,
            quantity_or_grams: item.quantity_or_grams,
            unit_price_cents,
            subtotal_cents,
        });
    }

    if let Some(payment) = &input.initial_payment
        && payment.amount_cents > total_cents
    {
        return Err(AppError::PaymentExceedsBalance);
    }

    tx.execute(
        "INSERT INTO orders (folio, customer_id, status, total_cents, due_at, notes, created_by)
         VALUES ('__pending__', ?1, 'received', ?2, ?3, ?4, ?5)",
        params![input.customer_id, total_cents, due_at, notes, created_by],
    )?;
    let order_id = tx.last_insert_rowid();
    let folio = format!("ORD-{order_id:04}");
    tx.execute(
        "UPDATE orders SET folio = ?1 WHERE id = ?2",
        params![folio, order_id],
    )?;

    for item in &prepared_items {
        tx.execute(
            "INSERT INTO order_items
             (order_id, service_id, service_name, pricing_type, quantity_or_grams, unit_price_cents, subtotal_cents)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                order_id,
                item.service_id,
                item.service_name,
                item.pricing_type.as_str(),
                item.quantity_or_grams,
                item.unit_price_cents,
                item.subtotal_cents,
            ],
        )?;
    }

    if let Some(payment) = &input.initial_payment {
        tx.execute(
            "INSERT INTO payments (order_id, method, amount_cents, created_by)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                order_id,
                payment.method.as_str(),
                payment.amount_cents,
                created_by
            ],
        )?;
    }

    tx.commit()?;
    get(conn, order_id)
}

pub fn update(conn: &mut Connection, id: i64, input: &UpdateOrderInput) -> AppResult<OrderDetail> {
    if input.items.is_empty() || input.items.len() > MAX_ORDER_ITEMS {
        return Err(AppError::Validation(
            "order must contain between 1 and 100 items",
        ));
    }

    let notes = input.notes.trim();
    if notes.chars().count() > NOTES_MAX_LEN {
        return Err(AppError::Validation("notes must be at most 500 characters"));
    }

    let due_at = input
        .due_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(due) = due_at
        && due.chars().count() > DUE_AT_MAX_LEN
    {
        return Err(AppError::Validation("invalid due date"));
    }

    let tx = conn.transaction()?;
    let summary = load_summary(&tx, id)?;
    if !summary.status.is_editable() {
        return Err(AppError::OrderNotEditable);
    }

    if input.customer_id != summary.customer_id {
        let customer_active: Option<i64> = tx
            .query_row(
                "SELECT active FROM customers WHERE id = ?1",
                params![input.customer_id],
                |row| row.get(0),
            )
            .optional()?;
        if customer_active != Some(1) {
            return Err(AppError::Validation("customer must exist and be active"));
        }
    }

    let existing_items = load_items(&tx, id)?;
    let mut existing_snapshots: HashMap<i64, (String, PricingType, i64)> =
        HashMap::with_capacity(existing_items.len());
    for item in existing_items {
        existing_snapshots.entry(item.service_id).or_insert((
            item.service_name,
            item.pricing_type,
            item.unit_price_cents,
        ));
    }

    let mut prepared_items = Vec::with_capacity(input.items.len());
    let mut total_cents: i64 = 0;

    for item in &input.items {
        let (service_name, pricing_type, unit_price_cents) =
            if let Some((name, ptype, price)) = existing_snapshots.get(&item.service_id) {
                (name.clone(), *ptype, *price)
            } else {
                let service_row: Option<(String, String, i64, i64)> = tx
                .query_row(
                    "SELECT name, pricing_type, price_cents, active FROM services WHERE id = ?1",
                    params![item.service_id],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .optional()?;
                let (name, pricing_type_raw, price_cents, active) =
                    service_row.ok_or(AppError::Validation("service must exist and be active"))?;
                if active == 0 {
                    return Err(AppError::Validation("service must exist and be active"));
                }
                (name, PricingType::parse(&pricing_type_raw)?, price_cents)
            };

        let subtotal_cents =
            calculate_item_subtotal_cents(pricing_type, item.quantity_or_grams, unit_price_cents)?;

        total_cents = total_cents
            .checked_add(subtotal_cents)
            .filter(|&sum| sum <= MAX_ORDER_TOTAL_CENTS)
            .ok_or(AppError::Validation("order total exceeds maximum allowed"))?;

        prepared_items.push(PreparedItem {
            service_id: item.service_id,
            service_name,
            pricing_type,
            quantity_or_grams: item.quantity_or_grams,
            unit_price_cents,
            subtotal_cents,
        });
    }

    if total_cents < summary.paid_cents {
        return Err(AppError::TotalBelowPaid);
    }

    tx.execute("DELETE FROM order_items WHERE order_id = ?1", params![id])?;
    for item in &prepared_items {
        tx.execute(
            "INSERT INTO order_items
             (order_id, service_id, service_name, pricing_type, quantity_or_grams, unit_price_cents, subtotal_cents)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                item.service_id,
                item.service_name,
                item.pricing_type.as_str(),
                item.quantity_or_grams,
                item.unit_price_cents,
                item.subtotal_cents,
            ],
        )?;
    }

    tx.execute(
        "UPDATE orders
         SET customer_id = ?1,
             total_cents = ?2,
             due_at = ?3,
             notes = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?5",
        params![input.customer_id, total_cents, due_at, notes, id],
    )?;

    tx.commit()?;
    get(conn, id)
}

pub fn update_status(
    conn: &Connection,
    id: i64,
    next_status: OrderStatus,
    allow_unpaid: bool,
) -> AppResult<OrderDetail> {
    let summary = load_summary(conn, id)?;
    if !summary.status.can_transition_to(next_status) {
        return Err(AppError::InvalidTransition);
    }
    if next_status == OrderStatus::Delivered {
        let disposition: Option<String> = conn
            .query_row(
                "SELECT disposition FROM order_storage WHERE order_id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        if matches!(disposition.as_deref(), Some(d) if d != "stored") {
            return Err(AppError::InvalidTransition);
        }
        if summary.balance_cents > 0 && !allow_unpaid {
            return Err(AppError::UnpaidOrder);
        }
    }

    if next_status == OrderStatus::Ready {
        conn.execute(
            "UPDATE orders
             SET status = ?1,
                 ready_at = COALESCE(ready_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?2",
            params![next_status.as_str(), id],
        )?;
    } else {
        conn.execute(
            "UPDATE orders
             SET status = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?2",
            params![next_status.as_str(), id],
        )?;
    }
    get(conn, id)
}

pub fn add_payment(
    conn: &mut Connection,
    order_id: i64,
    created_by: i64,
    input: &PaymentInput,
) -> AppResult<OrderDetail> {
    if input.amount_cents <= 0 {
        return Err(AppError::Validation("payment amount must be positive"));
    }

    let tx = conn.transaction()?;
    crate::cash::require_open(&tx)?;
    let summary = load_summary(&tx, order_id)?;
    if input.amount_cents > summary.balance_cents {
        return Err(AppError::PaymentExceedsBalance);
    }

    tx.execute(
        "INSERT INTO payments (order_id, method, amount_cents, created_by)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            order_id,
            input.method.as_str(),
            input.amount_cents,
            created_by
        ],
    )?;
    tx.execute(
        "UPDATE orders
         SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![order_id],
    )?;
    tx.commit()?;
    get(conn, order_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::customers::{self, CustomerInput};
    use crate::db;
    use crate::services::{self, ServiceInput};

    fn seed_fixture_closed() -> (Connection, i64, i64, i64, i64) {
        let conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Ana', 'hash', 'admin')",
            [],
        )
        .unwrap();
        let user_id = conn.last_insert_rowid();

        let customer = customers::create(
            &conn,
            &CustomerInput {
                name: "María López".into(),
                phone: "5512345678".into(),
                notes: "".into(),
            },
        )
        .unwrap();

        let kg_service = services::create(
            &conn,
            &ServiceInput {
                name: "Lavado por kilo".into(),
                pricing_type: PricingType::Kg,
                price_cents: 2850,
            },
        )
        .unwrap();

        let piece_service = services::create(
            &conn,
            &ServiceInput {
                name: "Edredón".into(),
                pricing_type: PricingType::Piece,
                price_cents: 12000,
            },
        )
        .unwrap();

        (conn, user_id, customer.id, kg_service.id, piece_service.id)
    }

    fn seed_fixture() -> (Connection, i64, i64, i64, i64) {
        let (mut conn, user_id, customer_id, kg_id, piece_id) = seed_fixture_closed();
        crate::cash::open_register(
            &mut conn,
            user_id,
            &crate::cash::OpenCashRegisterInput {
                opening_cents: 50_000,
                notes: String::new(),
            },
        )
        .unwrap();
        (conn, user_id, customer_id, kg_id, piece_id)
    }

    #[test]
    fn blocks_payments_when_cash_register_is_closed_but_allows_unpaid_orders() {
        let (mut conn, user_id, customer_id, kg_id, _) = seed_fixture_closed();

        // Creating an order with an initial payment fails while register is closed
        let paid_attempt = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 1000,
                }),
            },
        );
        assert!(matches!(paid_attempt, Err(AppError::CashRegisterClosed)));

        // Creating an order without payment succeeds
        let unpaid = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: None,
            },
        )
        .unwrap();

        // Adding a payment fails while register is closed
        let pay_attempt = add_payment(
            &mut conn,
            unpaid.summary.id,
            user_id,
            &PaymentInput {
                method: PaymentMethod::Cash,
                amount_cents: 2850,
            },
        );
        assert!(matches!(pay_attempt, Err(AppError::CashRegisterClosed)));
    }

    #[test]
    fn calculates_piece_and_kg_subtotals_with_integer_half_up_rounding() {
        assert_eq!(
            calculate_item_subtotal_cents(PricingType::Piece, 3, 1500).unwrap(),
            4500
        );
        assert_eq!(
            calculate_item_subtotal_cents(PricingType::Kg, 1000, 2850).unwrap(),
            2850
        );
        assert_eq!(
            calculate_item_subtotal_cents(PricingType::Kg, 2500, 2850).unwrap(),
            7125
        );
        // 1500g * 2501 / 1000 = 3751.5 -> 3752
        assert_eq!(
            calculate_item_subtotal_cents(PricingType::Kg, 1500, 2501).unwrap(),
            3752
        );
        // Tiny positive weight with positive price rounds up to at least 1 cent
        assert_eq!(
            calculate_item_subtotal_cents(PricingType::Kg, 1, 100).unwrap(),
            1
        );

        assert!(matches!(
            calculate_item_subtotal_cents(PricingType::Kg, 0, 2850),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            calculate_item_subtotal_cents(PricingType::Piece, MAX_PIECE_QUANTITY + 1, 100),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            calculate_item_subtotal_cents(PricingType::Kg, MAX_WEIGHT_GRAMS + 1, 100),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn create_generates_folio_snapshots_prices_and_records_deposit() {
        let (mut conn, user_id, customer_id, kg_id, piece_id) = seed_fixture();

        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![
                    OrderItemInput {
                        service_id: kg_id,
                        quantity_or_grams: 2500, // 7125 cents
                    },
                    OrderItemInput {
                        service_id: piece_id,
                        quantity_or_grams: 1, // 12000 cents
                    },
                ],
                due_at: Some("2026-06-16T18:00:00.000Z".into()),
                notes: "  Sin suavizante  ".into(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 5000,
                }),
            },
        )
        .unwrap();

        assert_eq!(created.summary.folio, "ORD-0001");
        assert_eq!(created.summary.status, OrderStatus::Received);
        assert_eq!(created.summary.total_cents, 19125);
        assert_eq!(created.summary.paid_cents, 5000);
        assert_eq!(created.summary.balance_cents, 14125);
        assert_eq!(created.summary.item_count, 2);
        assert_eq!(created.summary.notes, "Sin suavizante");
        assert_eq!(created.summary.created_by_name, "Ana");
        assert_eq!(created.items.len(), 2);
        assert_eq!(created.payments.len(), 1);

        // Editing the service price afterward must NOT alter the existing order snapshot
        services::update(
            &conn,
            kg_id,
            &ServiceInput {
                name: "Lavado Premium".into(),
                pricing_type: PricingType::Kg,
                price_cents: 5000,
            },
        )
        .unwrap();
        let reloaded = get(&conn, created.summary.id).unwrap();
        assert_eq!(reloaded.items[0].service_name, "Lavado por kilo");
        assert_eq!(reloaded.items[0].unit_price_cents, 2850);
        assert_eq!(reloaded.items[0].subtotal_cents, 7125);
    }

    #[test]
    fn create_rejects_invalid_inputs_and_inactive_references() {
        let (mut conn, user_id, customer_id, kg_id, _) = seed_fixture();

        // Empty items
        assert!(matches!(
            create(
                &mut conn,
                user_id,
                &CreateOrderInput {
                    customer_id,
                    items: vec![],
                    due_at: None,
                    notes: "".into(),
                    initial_payment: None,
                },
            ),
            Err(AppError::Validation(_))
        ));

        // Initial payment exceeding total (1000g @ 2850 = 2850)
        assert!(matches!(
            create(
                &mut conn,
                user_id,
                &CreateOrderInput {
                    customer_id,
                    items: vec![OrderItemInput {
                        service_id: kg_id,
                        quantity_or_grams: 1000,
                    }],
                    due_at: None,
                    notes: "".into(),
                    initial_payment: Some(PaymentInput {
                        method: PaymentMethod::Card,
                        amount_cents: 2851,
                    }),
                },
            ),
            Err(AppError::PaymentExceedsBalance)
        ));

        // Archived customer cannot receive new orders
        customers::set_active(&conn, customer_id, false).unwrap();
        assert!(matches!(
            create(
                &mut conn,
                user_id,
                &CreateOrderInput {
                    customer_id,
                    items: vec![OrderItemInput {
                        service_id: kg_id,
                        quantity_or_grams: 1000,
                    }],
                    due_at: None,
                    notes: "".into(),
                    initial_payment: None,
                },
            ),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn status_transitions_are_linear_and_require_zero_balance_for_delivery() {
        let (mut conn, user_id, customer_id, kg_id, _) = seed_fixture();
        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: "".into(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 1000,
                }),
            },
        )
        .unwrap();
        let id = created.summary.id;

        // Skipping straight to Ready or Delivered fails
        assert!(matches!(
            update_status(&conn, id, OrderStatus::Ready, false),
            Err(AppError::InvalidTransition)
        ));
        assert!(matches!(
            update_status(&conn, id, OrderStatus::Delivered, false),
            Err(AppError::InvalidTransition)
        ));

        let in_prog = update_status(&conn, id, OrderStatus::InProgress, false).unwrap();
        assert_eq!(in_prog.summary.status, OrderStatus::InProgress);

        // Moving backward fails
        assert!(matches!(
            update_status(&conn, id, OrderStatus::Received, false),
            Err(AppError::InvalidTransition)
        ));

        let ready = update_status(&conn, id, OrderStatus::Ready, false).unwrap();
        assert_eq!(ready.summary.status, OrderStatus::Ready);

        // Delivery blocked while balance > 0 unless credit delivery is explicitly confirmed
        assert!(matches!(
            update_status(&conn, id, OrderStatus::Delivered, false),
            Err(AppError::UnpaidOrder)
        ));

        // Overpaying fails
        assert!(matches!(
            add_payment(
                &mut conn,
                id,
                user_id,
                &PaymentInput {
                    method: PaymentMethod::Transfer,
                    amount_cents: 1851,
                },
            ),
            Err(AppError::PaymentExceedsBalance)
        ));

        // Paying remaining balance (1850 cents) settles the order
        let paid = add_payment(
            &mut conn,
            id,
            user_id,
            &PaymentInput {
                method: PaymentMethod::Transfer,
                amount_cents: 1850,
            },
        )
        .unwrap();
        assert_eq!(paid.summary.paid_cents, 2850);
        assert_eq!(paid.summary.balance_cents, 0);
        assert_eq!(paid.payments.len(), 2);

        // Now delivery succeeds
        let delivered = update_status(&conn, id, OrderStatus::Delivered, false).unwrap();
        assert_eq!(delivered.summary.status, OrderStatus::Delivered);
    }

    #[test]
    fn allows_credit_delivery_and_subsequent_payment_settlement() {
        let (mut conn, user_id, customer_id, kg_id, _) = seed_fixture();
        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 2000, // 5700 cents
                }],
                due_at: None,
                notes: "Cliente de confianza".into(),
                initial_payment: None,
            },
        )
        .unwrap();
        let id = created.summary.id;

        update_status(&conn, id, OrderStatus::InProgress, false).unwrap();
        update_status(&conn, id, OrderStatus::Ready, false).unwrap();

        // Standard delivery still rejects unpaid order
        assert!(matches!(
            update_status(&conn, id, OrderStatus::Delivered, false),
            Err(AppError::UnpaidOrder)
        ));

        // Credit delivery succeeds and keeps pending balance intact
        let delivered = update_status(&conn, id, OrderStatus::Delivered, true).unwrap();
        assert_eq!(delivered.summary.status, OrderStatus::Delivered);
        assert_eq!(delivered.summary.balance_cents, 5700);

        // Appears in only_with_balance filter
        let unpaid_list = list(&conn, None, None, true).unwrap();
        assert_eq!(unpaid_list.len(), 1);
        assert_eq!(unpaid_list[0].id, id);

        // Customer pays part now and settles the rest later
        let partial = add_payment(
            &mut conn,
            id,
            user_id,
            &PaymentInput {
                method: PaymentMethod::Cash,
                amount_cents: 2000,
            },
        )
        .unwrap();
        assert_eq!(partial.summary.status, OrderStatus::Delivered);
        assert_eq!(partial.summary.balance_cents, 3700);
        assert_eq!(list(&conn, None, None, true).unwrap().len(), 1);

        let settled = add_payment(
            &mut conn,
            id,
            user_id,
            &PaymentInput {
                method: PaymentMethod::Transfer,
                amount_cents: 3700,
            },
        )
        .unwrap();
        assert_eq!(settled.summary.balance_cents, 0);
        assert!(list(&conn, None, None, true).unwrap().is_empty());
    }

    #[test]
    fn list_searches_by_folio_phone_or_name_and_filters_by_status() {
        let (mut conn, user_id, customer_id, kg_id, _) = seed_fixture();
        let second_customer = customers::create(
            &conn,
            &CustomerInput {
                name: "Pedro 100% Real".into(),
                phone: "5598765432".into(),
                notes: "".into(),
            },
        )
        .unwrap();

        let o1 = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: "".into(),
                initial_payment: None,
            },
        )
        .unwrap();

        let o2 = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: second_customer.id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 2000,
                }],
                due_at: None,
                notes: "".into(),
                initial_payment: None,
            },
        )
        .unwrap();

        update_status(&conn, o1.summary.id, OrderStatus::InProgress, false).unwrap();

        // By folio (case-insensitive)
        let by_folio = list(&conn, Some("ord-0002"), None, false).unwrap();
        assert_eq!(by_folio.len(), 1);
        assert_eq!(by_folio[0].id, o2.summary.id);

        // By phone
        let by_phone = list(&conn, Some("9876"), None, false).unwrap();
        assert_eq!(by_phone.len(), 1);
        assert_eq!(by_phone[0].id, o2.summary.id);

        // By name with literal '%' wildcard
        let by_percent = list(&conn, Some("%"), None, false).unwrap();
        assert_eq!(by_percent.len(), 1);
        assert_eq!(by_percent[0].id, o2.summary.id);

        // Filter by status
        let in_progress = list(&conn, None, Some(OrderStatus::InProgress), false).unwrap();
        assert_eq!(in_progress.len(), 1);
        assert_eq!(in_progress[0].id, o1.summary.id);

        // Missing query returns empty vec
        assert!(
            list(&conn, Some("ORD-9999"), None, false)
                .unwrap()
                .is_empty()
        );

        // Exact folio lookup (case-insensitive and numeric shorthand)
        assert_eq!(
            get_by_folio(&conn, "ord-0002").unwrap().summary.id,
            o2.summary.id
        );
        assert_eq!(get_by_folio(&conn, "2").unwrap().summary.id, o2.summary.id);
        assert!(matches!(
            get_by_folio(&conn, "ORD-9999"),
            Err(AppError::NotFound)
        ));
        assert!(matches!(
            get_by_folio(&conn, "   "),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn update_modifies_received_and_in_progress_orders_and_recalculates_totals() {
        let (mut conn, user_id, customer_id, kg_id, piece_id) = seed_fixture();
        let other_customer = customers::create(
            &conn,
            &CustomerInput {
                name: "Luis Gómez".into(),
                phone: "5599887766".into(),
                notes: String::new(),
            },
        )
        .unwrap();

        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 2500,
                }],
                due_at: None,
                notes: "Original".into(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 2000,
                }),
            },
        )
        .unwrap();

        update_status(&conn, created.summary.id, OrderStatus::InProgress, false).unwrap();

        let updated = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id: other_customer.id,
                items: vec![
                    OrderItemInput {
                        service_id: kg_id,
                        quantity_or_grams: 3000,
                    },
                    OrderItemInput {
                        service_id: piece_id,
                        quantity_or_grams: 1,
                    },
                ],
                due_at: Some("2026-07-01T18:00:00.000Z".into()),
                notes: "  Ajuste en proceso  ".into(),
            },
        )
        .unwrap();

        assert_eq!(updated.summary.folio, created.summary.folio);
        assert_eq!(updated.summary.status, OrderStatus::InProgress);
        assert_eq!(updated.summary.customer_id, other_customer.id);
        assert_eq!(updated.summary.customer_name, "Luis Gómez");
        assert_eq!(updated.summary.total_cents, 3 * 2850 + 12000);
        assert_eq!(updated.summary.paid_cents, 2000);
        assert_eq!(updated.summary.balance_cents, 3 * 2850 + 12000 - 2000);
        assert_eq!(updated.summary.item_count, 2);
        assert_eq!(
            updated.summary.due_at.as_deref(),
            Some("2026-07-01T18:00:00.000Z")
        );
        assert_eq!(updated.summary.notes, "Ajuste en proceso");
        assert_eq!(updated.items.len(), 2);
    }

    #[test]
    fn update_rejects_ready_or_delivered_orders_and_totals_below_paid() {
        let (mut conn, user_id, customer_id, kg_id, piece_id) = seed_fixture();

        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: piece_id,
                    quantity_or_grams: 1,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 5000,
                }),
            },
        )
        .unwrap();

        update_status(&conn, created.summary.id, OrderStatus::InProgress, false).unwrap();

        // Total ($28.50) < already paid ($50.00) must be rejected.
        let below_paid = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: String::new(),
            },
        );
        assert!(matches!(below_paid, Err(AppError::TotalBelowPaid)));

        // Ready orders cannot be modified.
        update_status(&conn, created.summary.id, OrderStatus::Ready, false).unwrap();
        let ready_edit = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: piece_id,
                    quantity_or_grams: 2,
                }],
                due_at: None,
                notes: "Tarde".into(),
            },
        );
        assert!(matches!(ready_edit, Err(AppError::OrderNotEditable)));

        // Delivered orders cannot be modified.
        update_status(&conn, created.summary.id, OrderStatus::Delivered, true).unwrap();
        let delivered_edit = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: piece_id,
                    quantity_or_grams: 2,
                }],
                due_at: None,
                notes: "Entregada".into(),
            },
        );
        assert!(matches!(delivered_edit, Err(AppError::OrderNotEditable)));
    }

    #[test]
    fn update_preserves_existing_item_price_snapshot_even_if_service_changed_or_archived() {
        let (mut conn, user_id, customer_id, kg_id, piece_id) = seed_fixture();

        let created = create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: kg_id,
                    quantity_or_grams: 1000,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: None,
            },
        )
        .unwrap();

        // Archive kg_id after order creation
        services::set_active(&conn, kg_id, false).unwrap();

        // Keeping kg_id with adjusted weight succeeds using original $28.50/kg snapshot
        let updated = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id,
                items: vec![
                    OrderItemInput {
                        service_id: kg_id,
                        quantity_or_grams: 2000,
                    },
                    OrderItemInput {
                        service_id: piece_id,
                        quantity_or_grams: 1,
                    },
                ],
                due_at: None,
                notes: String::new(),
            },
        )
        .unwrap();
        assert_eq!(updated.items[0].unit_price_cents, 2850);
        assert_eq!(updated.items[0].subtotal_cents, 5700);
        assert_eq!(updated.summary.total_cents, 5700 + 12000);

        // Adding a brand-new archived service is rejected
        let archived_extra = services::create(
            &conn,
            &ServiceInput {
                name: "Servicio viejo".into(),
                pricing_type: PricingType::Piece,
                price_cents: 1000,
            },
        )
        .unwrap();
        services::set_active(&conn, archived_extra.id, false).unwrap();

        let bad = update(
            &mut conn,
            created.summary.id,
            &UpdateOrderInput {
                customer_id,
                items: vec![OrderItemInput {
                    service_id: archived_extra.id,
                    quantity_or_grams: 1,
                }],
                due_at: None,
                notes: String::new(),
            },
        );
        assert!(matches!(bad, Err(AppError::Validation(_))));
    }
}
