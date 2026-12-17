//! Customer catalog domain logic.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const NAME_MAX_LEN: usize = 80;
pub const PHONE_MAX_LEN: usize = 25;
pub const NOTES_MAX_LEN: usize = 500;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Customer {
    pub id: i64,
    pub name: String,
    pub phone: String,
    pub notes: String,
    pub active: bool,
    pub pending_balance_cents: i64,
    pub unpaid_orders_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerInput {
    pub name: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub notes: String,
}

struct NormalizedCustomer<'a> {
    name: &'a str,
    phone: &'a str,
    notes: &'a str,
}

fn validate(input: &CustomerInput) -> AppResult<NormalizedCustomer<'_>> {
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > NAME_MAX_LEN {
        return Err(AppError::Validation(
            "customer name must be 1 to 80 characters",
        ));
    }
    let phone = input.phone.trim();
    if phone.chars().count() > PHONE_MAX_LEN {
        return Err(AppError::Validation("phone must be at most 25 characters"));
    }
    let notes = input.notes.trim();
    if notes.chars().count() > NOTES_MAX_LEN {
        return Err(AppError::Validation("notes must be at most 500 characters"));
    }
    Ok(NormalizedCustomer { name, phone, notes })
}

fn fold_accent(ch: char) -> char {
    match ch {
        'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ý' | 'ÿ' => 'y',
        'ç' => 'c',
        other => other,
    }
}

fn normalize_name(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut prev_space = true;
    for ch in name.trim().chars() {
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            for lower in ch.to_lowercase() {
                out.push(fold_accent(lower));
            }
            prev_space = false;
        }
    }
    out
}

fn normalize_phone(phone: &str) -> String {
    let trimmed = phone.trim();
    let digits: String = trimmed.chars().filter(char::is_ascii_digit).collect();
    if trimmed.starts_with("+52") {
        if digits.len() == 13
            && let Some(stripped) = digits.strip_prefix("521")
        {
            return stripped.to_string();
        }
        if digits.len() == 12
            && let Some(stripped) = digits.strip_prefix("52")
        {
            return stripped.to_string();
        }
    }
    digits
}

fn ensure_no_active_duplicate(
    conn: &Connection,
    name: &str,
    phone: &str,
    exclude_id: Option<i64>,
) -> AppResult<()> {
    let norm_name = normalize_name(name);
    let norm_phone = normalize_phone(phone);

    let mut stmt = conn.prepare(
        "SELECT name, phone
         FROM customers
         WHERE active = 1 AND (?1 IS NULL OR id != ?1)",
    )?;
    let rows = stmt.query_map(params![exclude_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut phone_conflict = false;
    for row in rows {
        let (existing_name, existing_phone) = row?;
        if normalize_name(&existing_name) == norm_name {
            return Err(AppError::DuplicateCustomerName);
        }
        if !norm_phone.is_empty() && normalize_phone(&existing_phone) == norm_phone {
            phone_conflict = true;
        }
    }
    if phone_conflict {
        return Err(AppError::DuplicateCustomerPhone);
    }
    Ok(())
}

const CUSTOMER_SELECT: &str = "
    SELECT c.id,
           c.name,
           c.phone,
           c.notes,
           c.active,
           COALESCE((
               SELECT SUM(MAX(o.total_cents - COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.order_id = o.id), 0), 0))
               FROM orders o
               WHERE o.customer_id = c.id
                 AND NOT EXISTS (
                     SELECT 1 FROM order_storage os
                     WHERE os.order_id = o.id AND os.disposition != 'stored'
                 )
           ), 0),
           (
               SELECT COUNT(*)
               FROM orders o
               WHERE o.customer_id = c.id
                 AND o.total_cents > COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.order_id = o.id), 0)
                 AND NOT EXISTS (
                     SELECT 1 FROM order_storage os
                     WHERE os.order_id = o.id AND os.disposition != 'stored'
                 )
           ),
           c.created_at,
           c.updated_at
    FROM customers c
";

fn map_row(row: &Row<'_>) -> rusqlite::Result<Customer> {
    Ok(Customer {
        id: row.get(0)?,
        name: row.get(1)?,
        phone: row.get(2)?,
        notes: row.get(3)?,
        active: row.get::<_, i64>(4)? != 0,
        pending_balance_cents: row.get(5)?,
        unpaid_orders_count: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn get_by_id(conn: &Connection, id: i64) -> AppResult<Customer> {
    let sql = format!("{CUSTOMER_SELECT} WHERE c.id = ?1");
    conn.query_row(&sql, params![id], map_row)
        .optional()?
        .ok_or(AppError::NotFound)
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

pub fn list(
    conn: &Connection,
    query: Option<&str>,
    include_inactive: bool,
) -> AppResult<Vec<Customer>> {
    let trimmed = query.map(str::trim).filter(|q| !q.is_empty());
    let sql = format!(
        "{CUSTOMER_SELECT}
         WHERE (?1 OR c.active = 1)
           AND (?2 IS NULL OR c.name LIKE ?2 ESCAPE '\\' OR c.phone LIKE ?2 ESCAPE '\\')
         ORDER BY c.name COLLATE NOCASE, c.id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let pattern = trimmed.map(escape_like);
    let rows = stmt.query_map(params![include_inactive, pattern], map_row)?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(AppError::from)
}

pub fn create(conn: &Connection, input: &CustomerInput) -> AppResult<Customer> {
    let normalized = validate(input)?;
    ensure_no_active_duplicate(conn, normalized.name, normalized.phone, None)?;
    conn.execute(
        "INSERT INTO customers (name, phone, notes) VALUES (?1, ?2, ?3)",
        params![normalized.name, normalized.phone, normalized.notes],
    )?;
    get_by_id(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &CustomerInput) -> AppResult<Customer> {
    let normalized = validate(input)?;
    let is_active: bool = conn
        .query_row(
            "SELECT active FROM customers WHERE id = ?1",
            params![id],
            |row| Ok(row.get::<_, i64>(0)? != 0),
        )
        .optional()?
        .ok_or(AppError::NotFound)?;
    if is_active {
        ensure_no_active_duplicate(conn, normalized.name, normalized.phone, Some(id))?;
    }
    conn.execute(
        "UPDATE customers
         SET name = ?1, phone = ?2, notes = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![normalized.name, normalized.phone, normalized.notes, id],
    )?;
    get_by_id(conn, id)
}

pub fn set_active(conn: &Connection, id: i64, active: bool) -> AppResult<Customer> {
    if active {
        let (name, phone): (String, String) = conn
            .query_row(
                "SELECT name, phone FROM customers WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(AppError::NotFound)?;
        ensure_no_active_duplicate(conn, &name, &phone, Some(id))?;
    }
    let changed = conn.execute(
        "UPDATE customers
         SET active = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![i64::from(active), id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    get_by_id(conn, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn sample(name: &str, phone: &str, notes: &str) -> CustomerInput {
        CustomerInput {
            name: name.into(),
            phone: phone.into(),
            notes: notes.into(),
        }
    }

    #[test]
    fn create_trims_fields_and_returns_active_customer() {
        let conn = db::open_in_memory().unwrap();
        let created = create(
            &conn,
            &sample("  María López  ", " 55 1234-5678 ", " Sin suavizante "),
        )
        .unwrap();
        assert_eq!(created.name, "María López");
        assert_eq!(created.phone, "55 1234-5678");
        assert_eq!(created.notes, "Sin suavizante");
        assert!(created.active);
    }

    #[test]
    fn create_rejects_empty_or_oversized_fields() {
        let conn = db::open_in_memory().unwrap();
        assert!(matches!(
            create(&conn, &sample("   ", "", "")),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(&conn, &sample(&"a".repeat(NAME_MAX_LEN + 1), "", "")),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(&conn, &sample("Ana", &"1".repeat(PHONE_MAX_LEN + 1), "")),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(&conn, &sample("Ana", "", &"n".repeat(NOTES_MAX_LEN + 1))),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn update_changes_fields_and_fails_on_missing_id() {
        let conn = db::open_in_memory().unwrap();
        let created = create(&conn, &sample("Ana", "5511112222", "")).unwrap();
        let updated = update(
            &conn,
            created.id,
            &sample("Ana García", "5599990000", "Alergia"),
        )
        .unwrap();
        assert_eq!(updated.id, created.id);
        assert_eq!(updated.name, "Ana García");
        assert_eq!(updated.phone, "5599990000");
        assert_eq!(updated.notes, "Alergia");

        assert!(matches!(
            update(&conn, 9999, &sample("Nadie", "", "")),
            Err(AppError::NotFound)
        ));
    }

    #[test]
    fn set_active_archives_and_reactivates_customer() {
        let conn = db::open_in_memory().unwrap();
        let created = create(&conn, &sample("Carlos", "5510101010", "")).unwrap();

        let archived = set_active(&conn, created.id, false).unwrap();
        assert!(!archived.active);
        assert!(list(&conn, None, false).unwrap().is_empty());
        assert_eq!(list(&conn, None, true).unwrap().len(), 1);

        let reactivated = set_active(&conn, created.id, true).unwrap();
        assert!(reactivated.active);
        assert_eq!(list(&conn, None, false).unwrap().len(), 1);

        assert!(matches!(
            set_active(&conn, 9999, false),
            Err(AppError::NotFound)
        ));
    }

    #[test]
    fn list_filters_by_name_or_phone_and_escapes_wildcards() {
        let conn = db::open_in_memory().unwrap();
        create(&conn, &sample("Sofía Torres", "5512345678", "")).unwrap();
        create(&conn, &sample("Pedro 100% Real", "5598765432", "")).unwrap();
        create(&conn, &sample("Ana Ruiz", "5500000000", "")).unwrap();

        let all = list(&conn, None, false).unwrap();
        assert_eq!(
            all.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(),
            vec!["Ana Ruiz", "Pedro 100% Real", "Sofía Torres"]
        );

        let by_name = list(&conn, Some("torres"), false).unwrap();
        assert_eq!(by_name.len(), 1);
        assert_eq!(by_name[0].name, "Sofía Torres");

        let by_phone = list(&conn, Some("9876"), false).unwrap();
        assert_eq!(by_phone.len(), 1);
        assert_eq!(by_phone[0].name, "Pedro 100% Real");

        // '%' must match literal percent, not every row.
        let literal_percent = list(&conn, Some("%"), false).unwrap();
        assert_eq!(literal_percent.len(), 1);
        assert_eq!(literal_percent[0].name, "Pedro 100% Real");
    }

    #[test]
    fn computes_live_pending_balance_and_unpaid_order_counts() {
        use crate::orders::{
            self, CreateOrderInput, OrderItemInput, OrderStatus, PaymentInput, PaymentMethod,
        };
        use crate::services::{self, PricingType, ServiceInput};

        let mut conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Ana', 'hash', 'admin')",
            [],
        )
        .unwrap();
        let user_id = conn.last_insert_rowid();
        crate::cash::open_register(
            &mut conn,
            user_id,
            &crate::cash::OpenCashRegisterInput {
                opening_cents: 10_000,
                notes: String::new(),
            },
        )
        .unwrap();

        let maria = create(&conn, &sample("María", "5511111111", "")).unwrap();
        assert_eq!(maria.pending_balance_cents, 0);
        assert_eq!(maria.unpaid_orders_count, 0);

        let svc = services::create(
            &conn,
            &ServiceInput {
                name: "Lavado".into(),
                pricing_type: PricingType::Piece,
                price_cents: 5000,
            },
        )
        .unwrap();

        // Delivered on credit with $20 deposit -> owes $30
        let o1 = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: maria.id,
                items: vec![OrderItemInput {
                    service_id: svc.id,
                    quantity_or_grams: 1,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 2000,
                }),
            },
        )
        .unwrap();
        orders::update_status(&conn, o1.summary.id, OrderStatus::InProgress, false).unwrap();
        orders::update_status(&conn, o1.summary.id, OrderStatus::Ready, false).unwrap();
        orders::update_status(&conn, o1.summary.id, OrderStatus::Delivered, true).unwrap();

        // Second unpaid order -> owes another $50 (total $80 across 2 orders)
        let _o2 = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: maria.id,
                items: vec![OrderItemInput {
                    service_id: svc.id,
                    quantity_or_grams: 1,
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: None,
            },
        )
        .unwrap();

        let listed = list(&conn, Some("María"), false).unwrap();
        assert_eq!(listed[0].pending_balance_cents, 8000);
        assert_eq!(listed[0].unpaid_orders_count, 2);

        // Settling o1 drops balance to $50 across 1 order
        orders::add_payment(
            &mut conn,
            o1.summary.id,
            user_id,
            &PaymentInput {
                method: PaymentMethod::Cash,
                amount_cents: 3000,
            },
        )
        .unwrap();
        let after_pay = list(&conn, Some("María"), false).unwrap();
        assert_eq!(after_pay[0].pending_balance_cents, 5000);
        assert_eq!(after_pay[0].unpaid_orders_count, 1);
    }

    #[test]
    fn create_rejects_duplicate_active_name_ignoring_case_accents_and_extra_spaces() {
        let conn = db::open_in_memory().unwrap();
        create(&conn, &sample("María López", "951 111-2222", "")).unwrap();

        assert!(matches!(
            create(&conn, &sample("maria lopez", "", "")),
            Err(AppError::DuplicateCustomerName)
        ));
        assert!(matches!(
            create(&conn, &sample("  MARÍA   LÓPEZ  ", "9519998888", "")),
            Err(AppError::DuplicateCustomerName)
        ));

        // Preserves Spanish 'ñ' distinction.
        create(&conn, &sample("José Peña", "", "")).unwrap();
        assert!(matches!(
            create(&conn, &sample("jose peña", "", "")),
            Err(AppError::DuplicateCustomerName)
        ));
        assert!(create(&conn, &sample("José Pena", "", "")).is_ok());
    }

    #[test]
    fn create_rejects_duplicate_active_phone_ignoring_formatting_and_allows_blank_phones() {
        let conn = db::open_in_memory().unwrap();
        create(&conn, &sample("Ana Ruiz", "951 248-75-99", "")).unwrap();

        assert!(matches!(
            create(&conn, &sample("Ana R.", "9512487599", "")),
            Err(AppError::DuplicateCustomerPhone)
        ));
        assert!(matches!(
            create(&conn, &sample("Otra Persona", "+52 951 248 7599", "")),
            Err(AppError::DuplicateCustomerPhone)
        ));
        assert!(matches!(
            create(&conn, &sample("Otra Persona 2", "+52 1 951-248-7599", "")),
            Err(AppError::DuplicateCustomerPhone)
        ));

        // Blank phones never collide with each other.
        create(&conn, &sample("Luis Gómez", "", "")).unwrap();
        create(&conn, &sample("Pedro Díaz", "   ", "")).unwrap();
    }

    #[test]
    fn update_allows_self_save_and_rejects_conflicts_with_other_active_customers() {
        let conn = db::open_in_memory().unwrap();
        let ana = create(&conn, &sample("Ana Ruiz", "55 1111-2222", "")).unwrap();
        let luis = create(&conn, &sample("Luis Pérez", "55 3333-4444", "")).unwrap();

        // Saving own unchanged name/phone with updated notes succeeds.
        let updated = update(
            &conn,
            ana.id,
            &sample("Ana Ruiz", "55 1111-2222", "Prefiere jabón neutro"),
        )
        .unwrap();
        assert_eq!(updated.notes, "Prefiere jabón neutro");

        // Changing Luis to conflict with Ana's name or phone fails.
        assert!(matches!(
            update(&conn, luis.id, &sample("ana  ruiz", "55 3333-4444", "")),
            Err(AppError::DuplicateCustomerName)
        ));
        assert!(matches!(
            update(&conn, luis.id, &sample("Luis Pérez", "5511112222", "")),
            Err(AppError::DuplicateCustomerPhone)
        ));
    }

    #[test]
    fn archive_allows_recreating_and_blocks_conflicting_reactivation() {
        let conn = db::open_in_memory().unwrap();
        let first = create(&conn, &sample("Carlos Méndez", "951 000-1122", "")).unwrap();
        set_active(&conn, first.id, false).unwrap();

        // Recreating while archived succeeds.
        let replacement = create(&conn, &sample("Carlos Mendez", "9510001122", "")).unwrap();
        assert_ne!(replacement.id, first.id);

        // Reactivating the archived duplicate fails.
        assert!(matches!(
            set_active(&conn, first.id, true),
            Err(AppError::DuplicateCustomerName)
        ));

        // Even with a renamed replacement, matching phone blocks reactivation.
        update(
            &conn,
            replacement.id,
            &sample("Carlos Nuevo", "9510001122", ""),
        )
        .unwrap();
        assert!(matches!(
            set_active(&conn, first.id, true),
            Err(AppError::DuplicateCustomerPhone)
        ));
    }
}
