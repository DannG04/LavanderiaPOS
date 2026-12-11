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

fn map_row(row: &Row<'_>) -> rusqlite::Result<Customer> {
    Ok(Customer {
        id: row.get(0)?,
        name: row.get(1)?,
        phone: row.get(2)?,
        notes: row.get(3)?,
        active: row.get::<_, i64>(4)? != 0,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

fn get_by_id(conn: &Connection, id: i64) -> AppResult<Customer> {
    conn.query_row(
        "SELECT id, name, phone, notes, active, created_at, updated_at
         FROM customers WHERE id = ?1",
        params![id],
        map_row,
    )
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
    let mut stmt = conn.prepare(
        "SELECT id, name, phone, notes, active, created_at, updated_at
         FROM customers
         WHERE (?1 OR active = 1)
           AND (?2 IS NULL OR name LIKE ?2 ESCAPE '\\' OR phone LIKE ?2 ESCAPE '\\')
         ORDER BY name COLLATE NOCASE, id",
    )?;
    let pattern = trimmed.map(escape_like);
    let rows = stmt.query_map(params![include_inactive, pattern], map_row)?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(AppError::from)
}

pub fn create(conn: &Connection, input: &CustomerInput) -> AppResult<Customer> {
    let normalized = validate(input)?;
    conn.execute(
        "INSERT INTO customers (name, phone, notes) VALUES (?1, ?2, ?3)",
        params![normalized.name, normalized.phone, normalized.notes],
    )?;
    get_by_id(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &CustomerInput) -> AppResult<Customer> {
    let normalized = validate(input)?;
    let changed = conn.execute(
        "UPDATE customers
         SET name = ?1, phone = ?2, notes = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![normalized.name, normalized.phone, normalized.notes, id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    get_by_id(conn, id)
}

pub fn set_active(conn: &Connection, id: i64, active: bool) -> AppResult<Customer> {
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
}
