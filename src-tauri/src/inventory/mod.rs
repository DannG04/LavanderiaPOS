//! Unclaimed garment storage inventory domain logic.
//!
//! Tracks `ready` orders waiting for customer pickup, their physical shelf
//! location, follow-up notes, waiting age against a configurable day threshold,
//! and controlled abandonment disposal (`donated`, `liquidated`, `discarded`).

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const LOCATION_MAX_LEN: usize = 60;
pub const CONTACT_NOTES_MAX_LEN: usize = 300;
pub const DISPOSED_REASON_MAX_LEN: usize = 300;
pub const DEFAULT_UNCLAIMED_DAYS: u16 = 30;
pub const MIN_UNCLAIMED_DAYS: u16 = 1;
pub const MAX_UNCLAIMED_DAYS: u16 = 365;

const KEY_UNCLAIMED_DAYS: &str = "unclaimed_days_threshold";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageDisposition {
    Stored,
    Donated,
    Liquidated,
    Discarded,
}

impl StorageDisposition {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Stored => "stored",
            Self::Donated => "donated",
            Self::Liquidated => "liquidated",
            Self::Discarded => "discarded",
        }
    }

    fn parse(value: &str) -> AppResult<Self> {
        match value {
            "stored" => Ok(Self::Stored),
            "donated" => Ok(Self::Donated),
            "liquidated" => Ok(Self::Liquidated),
            "discarded" => Ok(Self::Discarded),
            other => Err(AppError::Internal(format!(
                "unknown storage disposition '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AbandonmentDisposition {
    Donated,
    Liquidated,
    Discarded,
}

impl AbandonmentDisposition {
    fn into_storage(self) -> StorageDisposition {
        match self {
            Self::Donated => StorageDisposition::Donated,
            Self::Liquidated => StorageDisposition::Liquidated,
            Self::Discarded => StorageDisposition::Discarded,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AgingBucket {
    Normal,
    Warning,
    Overdue,
    Disposed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryItem {
    pub order_id: i64,
    pub folio: String,
    pub customer_name: String,
    pub customer_phone: String,
    pub item_summary: String,
    pub item_count: i64,
    pub total_cents: i64,
    pub balance_cents: i64,
    pub ready_at: String,
    pub days_waiting: i64,
    pub aging: AgingBucket,
    pub location: String,
    pub contact_notes: String,
    pub disposition: StorageDisposition,
    pub disposed_reason: String,
    pub disposed_by_name: Option<String>,
    pub disposed_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryOverview {
    pub threshold_days: u16,
    pub stored_count: usize,
    pub warning_count: usize,
    pub overdue_count: usize,
    pub disposed_count: usize,
    pub items: Vec<InventoryItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStorageInput {
    pub location: String,
    pub contact_notes: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisposeStorageInput {
    pub disposition: AbandonmentDisposition,
    #[serde(default)]
    pub reason: String,
}

pub fn load_threshold_days(conn: &Connection) -> AppResult<u16> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![KEY_UNCLAIMED_DAYS],
            |row| row.get(0),
        )
        .optional()?;
    let days = raw
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|&d| (MIN_UNCLAIMED_DAYS..=MAX_UNCLAIMED_DAYS).contains(&d))
        .unwrap_or(DEFAULT_UNCLAIMED_DAYS);
    Ok(days)
}

pub fn save_threshold_days(conn: &Connection, days: u16) -> AppResult<u16> {
    if !(MIN_UNCLAIMED_DAYS..=MAX_UNCLAIMED_DAYS).contains(&days) {
        return Err(AppError::Validation(
            "unclaimed days threshold must be between 1 and 365",
        ));
    }
    conn.execute(
        "INSERT INTO settings (key, value, updated_at)
         VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             updated_at = excluded.updated_at",
        params![KEY_UNCLAIMED_DAYS, days.to_string()],
    )?;
    Ok(days)
}

pub fn compute_days_waiting(ready_at_iso: &str, now: DateTime<Utc>) -> i64 {
    match DateTime::parse_from_rfc3339(ready_at_iso) {
        Ok(dt) => {
            let diff = now.signed_duration_since(dt.with_timezone(&Utc));
            diff.num_days().max(0)
        }
        Err(_) => 0,
    }
}

pub fn classify_aging(
    disposition: StorageDisposition,
    days_waiting: i64,
    threshold_days: u16,
) -> AgingBucket {
    if disposition != StorageDisposition::Stored {
        return AgingBucket::Disposed;
    }
    let threshold = i64::from(threshold_days);
    let warning_start = (threshold / 2).max(1);
    if days_waiting >= threshold {
        AgingBucket::Overdue
    } else if days_waiting >= warning_start {
        AgingBucket::Warning
    } else {
        AgingBucket::Normal
    }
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

pub fn list_inventory(conn: &Connection, query: Option<&str>) -> AppResult<InventoryOverview> {
    list_inventory_at(conn, query, Utc::now())
}

pub fn list_inventory_at(
    conn: &Connection,
    query: Option<&str>,
    now: DateTime<Utc>,
) -> AppResult<InventoryOverview> {
    let threshold_days = load_threshold_days(conn)?;
    let pattern = query
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(escape_like);

    let mut stmt = conn.prepare(
        "SELECT o.id,
                o.folio,
                c.name,
                c.phone,
                COALESCE((SELECT GROUP_CONCAT(oi.service_name, ', ')
                          FROM order_items oi WHERE oi.order_id = o.id), ''),
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id),
                o.total_cents,
                COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.order_id = o.id), 0),
                COALESCE(o.ready_at, o.updated_at),
                COALESCE(s.location, ''),
                COALESCE(s.contact_notes, ''),
                COALESCE(s.disposition, 'stored'),
                COALESCE(s.disposed_reason, ''),
                du.name,
                s.disposed_at
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         LEFT JOIN order_storage s ON s.order_id = o.id
         LEFT JOIN users du ON du.id = s.disposed_by
         WHERE o.status = 'ready'
           AND (?1 IS NULL
                OR o.folio LIKE ?1 ESCAPE '\\'
                OR c.name LIKE ?1 ESCAPE '\\'
                OR c.phone LIKE ?1 ESCAPE '\\'
                OR COALESCE(s.location, '') LIKE ?1 ESCAPE '\\')
         ORDER BY
           CASE WHEN COALESCE(s.disposition, 'stored') = 'stored' THEN 0 ELSE 1 END,
           COALESCE(o.ready_at, o.updated_at) ASC,
           o.id ASC",
    )?;

    let rows = stmt.query_map(params![pattern], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, i64>(5)?,
            row.get::<_, i64>(6)?,
            row.get::<_, i64>(7)?,
            row.get::<_, String>(8)?,
            row.get::<_, String>(9)?,
            row.get::<_, String>(10)?,
            row.get::<_, String>(11)?,
            row.get::<_, String>(12)?,
            row.get::<_, Option<String>>(13)?,
            row.get::<_, Option<String>>(14)?,
        ))
    })?;

    let mut items = Vec::new();
    let mut stored_count = 0usize;
    let mut warning_count = 0usize;
    let mut overdue_count = 0usize;
    let mut disposed_count = 0usize;

    for row in rows {
        let (
            order_id,
            folio,
            customer_name,
            customer_phone,
            item_summary,
            item_count,
            total_cents,
            paid_cents,
            ready_at,
            location,
            contact_notes,
            disposition_raw,
            disposed_reason,
            disposed_by_name,
            disposed_at,
        ) = row?;

        let disposition = StorageDisposition::parse(&disposition_raw)?;
        let days_waiting = compute_days_waiting(&ready_at, now);
        let aging = classify_aging(disposition, days_waiting, threshold_days);
        let balance_cents = total_cents.saturating_sub(paid_cents).max(0);

        match aging {
            AgingBucket::Normal => stored_count += 1,
            AgingBucket::Warning => {
                stored_count += 1;
                warning_count += 1;
            }
            AgingBucket::Overdue => {
                stored_count += 1;
                overdue_count += 1;
            }
            AgingBucket::Disposed => disposed_count += 1,
        }

        items.push(InventoryItem {
            order_id,
            folio,
            customer_name,
            customer_phone,
            item_summary,
            item_count,
            total_cents,
            balance_cents,
            ready_at,
            days_waiting,
            aging,
            location,
            contact_notes,
            disposition,
            disposed_reason,
            disposed_by_name,
            disposed_at,
        });
    }

    Ok(InventoryOverview {
        threshold_days,
        stored_count,
        warning_count,
        overdue_count,
        disposed_count,
        items,
    })
}

fn ensure_ready_order(conn: &Connection, order_id: i64) -> AppResult<()> {
    let status: Option<String> = conn
        .query_row(
            "SELECT status FROM orders WHERE id = ?1",
            params![order_id],
            |row| row.get(0),
        )
        .optional()?;
    match status.as_deref() {
        Some("ready") => Ok(()),
        Some(_) => Err(AppError::InvalidTransition),
        None => Err(AppError::NotFound),
    }
}

pub fn update_storage(
    conn: &Connection,
    order_id: i64,
    input: &UpdateStorageInput,
) -> AppResult<()> {
    ensure_ready_order(conn, order_id)?;

    let location = input.location.trim();
    if location.chars().count() > LOCATION_MAX_LEN {
        return Err(AppError::Validation(
            "location must be at most 60 characters",
        ));
    }
    let contact_notes = input.contact_notes.trim();
    if contact_notes.chars().count() > CONTACT_NOTES_MAX_LEN {
        return Err(AppError::Validation(
            "contact notes must be at most 300 characters",
        ));
    }

    conn.execute(
        "INSERT INTO order_storage (order_id, location, contact_notes, updated_at)
         VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(order_id) DO UPDATE SET
             location = excluded.location,
             contact_notes = excluded.contact_notes,
             updated_at = excluded.updated_at",
        params![order_id, location, contact_notes],
    )?;
    Ok(())
}

pub fn dispose_order(
    conn: &Connection,
    order_id: i64,
    admin_user_id: i64,
    input: &DisposeStorageInput,
) -> AppResult<()> {
    ensure_ready_order(conn, order_id)?;

    let reason = input.reason.trim();
    if reason.chars().count() > DISPOSED_REASON_MAX_LEN {
        return Err(AppError::Validation(
            "disposal reason must be at most 300 characters",
        ));
    }
    let disposition = input.disposition.into_storage();

    conn.execute(
        "INSERT INTO order_storage
            (order_id, disposition, disposed_reason, disposed_by, disposed_at, updated_at)
         VALUES (
            ?1,
            ?2,
            ?3,
            ?4,
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         )
         ON CONFLICT(order_id) DO UPDATE SET
             disposition = excluded.disposition,
             disposed_reason = excluded.disposed_reason,
             disposed_by = excluded.disposed_by,
             disposed_at = excluded.disposed_at,
             updated_at = excluded.updated_at",
        params![order_id, disposition.as_str(), reason, admin_user_id],
    )?;
    Ok(())
}

pub fn restore_order(conn: &Connection, order_id: i64) -> AppResult<()> {
    ensure_ready_order(conn, order_id)?;
    conn.execute(
        "UPDATE order_storage
         SET disposition = 'stored',
             disposed_reason = '',
             disposed_by = NULL,
             disposed_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE order_id = ?1",
        params![order_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use chrono::Duration;

    use super::*;
    use crate::customers::{self, CustomerInput};
    use crate::db;
    use crate::orders::{self, CreateOrderInput, OrderItemInput, OrderStatus};
    use crate::services::{self, PricingType, ServiceInput};

    fn seed_ready_order() -> (Connection, i64, i64) {
        let mut conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Ana', 'hash', 'admin')",
            [],
        )
        .unwrap();
        let admin_id = conn.last_insert_rowid();
        let customer = customers::create(
            &conn,
            &CustomerInput {
                name: "Rosa Méndez".into(),
                phone: "9511112233".into(),
                notes: String::new(),
            },
        )
        .unwrap();
        let service = services::create(
            &conn,
            &ServiceInput {
                name: "Cobertor matrimonial".into(),
                pricing_type: PricingType::Piece,
                price_cents: 13000,
            },
        )
        .unwrap();
        let created = orders::create(
            &mut conn,
            admin_id,
            &CreateOrderInput {
                customer_id: customer.id,
                items: vec![OrderItemInput {
                    service_id: service.id,
                    quantity_or_grams: 1,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: None,
            },
        )
        .unwrap();
        orders::update_status(&conn, created.summary.id, OrderStatus::InProgress, false).unwrap();
        orders::update_status(&conn, created.summary.id, OrderStatus::Ready, false).unwrap();
        (conn, admin_id, created.summary.id)
    }

    #[test]
    fn classifies_aging_against_configurable_threshold() {
        assert_eq!(
            classify_aging(StorageDisposition::Stored, 0, 30),
            AgingBucket::Normal
        );
        assert_eq!(
            classify_aging(StorageDisposition::Stored, 14, 30),
            AgingBucket::Normal
        );
        assert_eq!(
            classify_aging(StorageDisposition::Stored, 15, 30),
            AgingBucket::Warning
        );
        assert_eq!(
            classify_aging(StorageDisposition::Stored, 30, 30),
            AgingBucket::Overdue
        );
        assert_eq!(
            classify_aging(StorageDisposition::Donated, 45, 30),
            AgingBucket::Disposed
        );
    }

    #[test]
    fn tracks_storage_location_overdue_status_disposal_and_restore() {
        let (conn, admin_id, order_id) = seed_ready_order();

        // Backdate ready_at to 35 days ago
        let now = Utc::now();
        let past = (now - Duration::days(35)).to_rfc3339();
        conn.execute(
            "UPDATE orders SET ready_at = ?1 WHERE id = ?2",
            params![past, order_id],
        )
        .unwrap();

        update_storage(
            &conn,
            order_id,
            &UpdateStorageInput {
                location: "  Anaquel B-2  ".into(),
                contact_notes: "  Se llamó el lunes  ".into(),
            },
        )
        .unwrap();

        let overview = list_inventory_at(&conn, Some("Anaquel B-2"), now).unwrap();
        assert_eq!(overview.threshold_days, 30);
        assert_eq!(overview.stored_count, 1);
        assert_eq!(overview.overdue_count, 1);
        assert_eq!(overview.items[0].location, "Anaquel B-2");
        assert_eq!(overview.items[0].contact_notes, "Se llamó el lunes");
        assert_eq!(overview.items[0].aging, AgingBucket::Overdue);

        // Dispose as donated -> blocks delivery until restored
        dispose_order(
            &conn,
            order_id,
            admin_id,
            &DisposeStorageInput {
                disposition: AbandonmentDisposition::Donated,
                reason: "Más de 30 días sin respuesta".into(),
            },
        )
        .unwrap();

        assert!(matches!(
            orders::update_status(&conn, order_id, OrderStatus::Delivered, false),
            Err(AppError::InvalidTransition)
        ));
        assert!(matches!(
            orders::update_status(&conn, order_id, OrderStatus::Delivered, true),
            Err(AppError::InvalidTransition)
        ));

        let disposed_view = list_inventory_at(&conn, None, now).unwrap();
        assert_eq!(disposed_view.stored_count, 0);
        assert_eq!(disposed_view.disposed_count, 1);
        assert_eq!(
            disposed_view.items[0].disposition,
            StorageDisposition::Donated
        );
        assert_eq!(
            disposed_view.items[0].disposed_by_name.as_deref(),
            Some("Ana")
        );

        // Restore back to stored
        restore_order(&conn, order_id).unwrap();
        let restored = list_inventory_at(&conn, None, now).unwrap();
        assert_eq!(restored.stored_count, 1);
        assert_eq!(restored.disposed_count, 0);
        assert_eq!(restored.items[0].disposition, StorageDisposition::Stored);
    }

    #[test]
    fn persists_and_validates_unclaimed_threshold_days() {
        let conn = db::open_in_memory().unwrap();
        assert_eq!(load_threshold_days(&conn).unwrap(), 30);
        assert_eq!(save_threshold_days(&conn, 45).unwrap(), 45);
        assert_eq!(load_threshold_days(&conn).unwrap(), 45);
        assert!(matches!(
            save_threshold_days(&conn, 0),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            save_threshold_days(&conn, 366),
            Err(AppError::Validation(_))
        ));
    }
}
