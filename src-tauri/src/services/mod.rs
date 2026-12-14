//! Laundry services catalog domain logic.

use rusqlite::{Connection, ErrorCode, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const NAME_MAX_LEN: usize = 80;
/// Upper bound ($1,000,000.00 MXN) to guard against nonsensical or overflowing prices.
pub const MAX_PRICE_CENTS: i64 = 100_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PricingType {
    Kg,
    Piece,
}

impl PricingType {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Kg => "kg",
            Self::Piece => "piece",
        }
    }

    pub(crate) fn parse(value: &str) -> AppResult<Self> {
        match value {
            "kg" => Ok(Self::Kg),
            "piece" => Ok(Self::Piece),
            other => Err(AppError::Internal(format!(
                "unknown pricing type '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub id: i64,
    pub name: String,
    pub pricing_type: PricingType,
    pub price_cents: i64,
    pub active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInput {
    pub name: String,
    pub pricing_type: PricingType,
    pub price_cents: i64,
}

fn validate(input: &ServiceInput) -> AppResult<&str> {
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > NAME_MAX_LEN {
        return Err(AppError::Validation(
            "service name must be 1 to 80 characters",
        ));
    }
    if input.price_cents <= 0 || input.price_cents > MAX_PRICE_CENTS {
        return Err(AppError::Validation("price must be greater than zero"));
    }
    Ok(name)
}

fn map_write_error(err: rusqlite::Error) -> AppError {
    if let rusqlite::Error::SqliteFailure(sqlite_err, _) = &err
        && sqlite_err.code == ErrorCode::ConstraintViolation
    {
        return AppError::Conflict("active service with this name already exists");
    }
    AppError::Database(err)
}

fn map_row(row: &Row<'_>) -> rusqlite::Result<(i64, String, String, i64, bool, String, String)> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get::<_, i64>(4)? != 0,
        row.get(5)?,
        row.get(6)?,
    ))
}

fn build_service(raw: (i64, String, String, i64, bool, String, String)) -> AppResult<Service> {
    Ok(Service {
        id: raw.0,
        name: raw.1,
        pricing_type: PricingType::parse(&raw.2)?,
        price_cents: raw.3,
        active: raw.4,
        created_at: raw.5,
        updated_at: raw.6,
    })
}

fn get_by_id(conn: &Connection, id: i64) -> AppResult<Service> {
    let raw = conn
        .query_row(
            "SELECT id, name, pricing_type, price_cents, active, created_at, updated_at
             FROM services WHERE id = ?1",
            params![id],
            map_row,
        )
        .optional()?
        .ok_or(AppError::NotFound)?;
    build_service(raw)
}

pub fn list(conn: &Connection, include_inactive: bool) -> AppResult<Vec<Service>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, pricing_type, price_cents, active, created_at, updated_at
         FROM services
         WHERE (?1 OR active = 1)
         ORDER BY name COLLATE NOCASE, id",
    )?;
    let rows = stmt.query_map(params![include_inactive], map_row)?;
    rows.map(|row| build_service(row?)).collect()
}

pub fn create(conn: &Connection, input: &ServiceInput) -> AppResult<Service> {
    let name = validate(input)?;
    conn.execute(
        "INSERT INTO services (name, pricing_type, price_cents) VALUES (?1, ?2, ?3)",
        params![name, input.pricing_type.as_str(), input.price_cents],
    )
    .map_err(map_write_error)?;
    get_by_id(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &ServiceInput) -> AppResult<Service> {
    let name = validate(input)?;
    let changed = conn
        .execute(
            "UPDATE services
             SET name = ?1,
                 pricing_type = ?2,
                 price_cents = ?3,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?4",
            params![name, input.pricing_type.as_str(), input.price_cents, id],
        )
        .map_err(map_write_error)?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    get_by_id(conn, id)
}

pub fn set_active(conn: &Connection, id: i64, active: bool) -> AppResult<Service> {
    let changed = conn
        .execute(
            "UPDATE services
             SET active = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?2",
            params![i64::from(active), id],
        )
        .map_err(map_write_error)?;
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    get_by_id(conn, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn sample(name: &str, pricing_type: PricingType, price_cents: i64) -> ServiceInput {
        ServiceInput {
            name: name.into(),
            pricing_type,
            price_cents,
        }
    }

    #[test]
    fn create_trims_name_and_stores_cents() {
        let conn = db::open_in_memory().unwrap();
        let svc = create(&conn, &sample("  Lavado por kilo  ", PricingType::Kg, 2850)).unwrap();
        assert_eq!(svc.name, "Lavado por kilo");
        assert_eq!(svc.pricing_type, PricingType::Kg);
        assert_eq!(svc.price_cents, 2850);
        assert!(svc.active);
    }

    #[test]
    fn create_rejects_invalid_name_or_price() {
        let conn = db::open_in_memory().unwrap();
        assert!(matches!(
            create(&conn, &sample("   ", PricingType::Kg, 1000)),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(
                &conn,
                &sample(&"x".repeat(NAME_MAX_LEN + 1), PricingType::Kg, 1000)
            ),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(&conn, &sample("Lavado", PricingType::Kg, 0)),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(&conn, &sample("Lavado", PricingType::Kg, -50)),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            create(
                &conn,
                &sample("Lavado", PricingType::Kg, MAX_PRICE_CENTS + 1)
            ),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn create_rejects_duplicate_active_name_case_insensitively() {
        let conn = db::open_in_memory().unwrap();
        create(&conn, &sample("Planchado", PricingType::Piece, 1500)).unwrap();
        assert!(matches!(
            create(&conn, &sample("planchado", PricingType::Piece, 2000)),
            Err(AppError::Conflict(_))
        ));
    }

    #[test]
    fn update_modifies_service_and_detects_conflicts_and_missing() {
        let conn = db::open_in_memory().unwrap();
        let s1 = create(&conn, &sample("Lavado", PricingType::Kg, 2500)).unwrap();
        let s2 = create(&conn, &sample("Edredón", PricingType::Piece, 12000)).unwrap();

        let updated = update(
            &conn,
            s1.id,
            &sample("Lavado Express", PricingType::Kg, 3500),
        )
        .unwrap();
        assert_eq!(updated.name, "Lavado Express");
        assert_eq!(updated.price_cents, 3500);

        assert!(matches!(
            update(
                &conn,
                s2.id,
                &sample("lavado express", PricingType::Piece, 12000)
            ),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            update(&conn, 9999, &sample("Otro", PricingType::Piece, 1000)),
            Err(AppError::NotFound)
        ));
    }

    #[test]
    fn archive_allows_recreating_name_and_blocks_conflicting_reactivation() {
        let conn = db::open_in_memory().unwrap();
        let first = create(&conn, &sample("Secado", PricingType::Kg, 1800)).unwrap();

        let archived = set_active(&conn, first.id, false).unwrap();
        assert!(!archived.active);
        assert!(list(&conn, false).unwrap().is_empty());
        assert_eq!(list(&conn, true).unwrap().len(), 1);

        // Creating a new active service with the same name succeeds.
        let replacement = create(&conn, &sample("Secado", PricingType::Kg, 2200)).unwrap();
        assert_ne!(replacement.id, first.id);

        // Reactivating the archived duplicate returns Conflict.
        assert!(matches!(
            set_active(&conn, first.id, true),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            set_active(&conn, 9999, false),
            Err(AppError::NotFound)
        ));
    }
}
