//! Scale abstraction (`trait Scale`) with `Manual`, `Mock`, and `Serial` drivers.

pub mod parser;
pub mod serial;

use std::collections::HashMap;

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub use serial::{SerialScale, list_serial_ports};

pub const PORT_NAME_MAX_LEN: usize = 64;
pub const DEFAULT_BAUD_RATE: u32 = 9600;
pub const DEFAULT_MOCK_GRAMS: i64 = 2500;
pub const VALID_BAUD_RATES: &[u32] = &[2400, 4800, 9600, 19200, 38400, 57600, 115200];

const KEY_SCALE_DRIVER: &str = "scale_driver";
const KEY_SCALE_PORT: &str = "scale_port";
const KEY_SCALE_BAUD_RATE: &str = "scale_baud_rate";
const KEY_SCALE_PROTOCOL: &str = "scale_protocol";
const KEY_SCALE_MOCK_GRAMS: &str = "scale_mock_grams";

/// Device-independent interface for reading weight in integer grams.
pub trait Scale: Send + Sync {
    fn read_weight(&self) -> AppResult<ScaleReading>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScaleDriver {
    Manual,
    Mock,
    Serial,
}

impl ScaleDriver {
    fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::Mock => "mock",
            Self::Serial => "serial",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "mock" => Self::Mock,
            "serial" => Self::Serial,
            _ => Self::Manual,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScaleProtocol {
    Generic,
    Torrey,
    Cas,
    Rhino,
}

impl ScaleProtocol {
    fn as_str(self) -> &'static str {
        match self {
            Self::Generic => "generic",
            Self::Torrey => "torrey",
            Self::Cas => "cas",
            Self::Rhino => "rhino",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "torrey" => Self::Torrey,
            "cas" => Self::Cas,
            "rhino" => Self::Rhino,
            _ => Self::Generic,
        }
    }

    /// Optional request bytes sent before reading from a request-mode serial scale.
    pub fn poll_command(self) -> Option<&'static [u8]> {
        match self {
            Self::Generic => None,
            Self::Torrey | Self::Rhino => Some(b"P"),
            Self::Cas => Some(b"W"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleConfig {
    pub driver: ScaleDriver,
    pub port_name: String,
    pub baud_rate: u32,
    pub protocol: ScaleProtocol,
    pub mock_grams: i64,
}

impl Default for ScaleConfig {
    fn default() -> Self {
        Self {
            driver: ScaleDriver::Manual,
            port_name: String::new(),
            baud_rate: DEFAULT_BAUD_RATE,
            protocol: ScaleProtocol::Generic,
            mock_grams: DEFAULT_MOCK_GRAMS,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerialPortInfo {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleReading {
    pub grams: i64,
    pub stable: bool,
    pub raw: String,
    pub driver: ScaleDriver,
    pub simulated: bool,
}

/// Fallback driver when no physical scale is configured.
pub struct ManualScale;

impl Scale for ManualScale {
    fn read_weight(&self) -> AppResult<ScaleReading> {
        Err(AppError::Hardware(
            "la báscula está en modo manual; ingresa el peso directamente o activa una báscula en Configuración"
                .into(),
        ))
    }
}

/// Simulated scale returning a fixed configured weight in grams.
pub struct MockScale {
    grams: i64,
}

impl MockScale {
    pub fn new(grams: i64) -> Self {
        Self { grams }
    }
}

impl Scale for MockScale {
    fn read_weight(&self) -> AppResult<ScaleReading> {
        if self.grams <= 0 || self.grams > parser::MAX_WEIGHT_GRAMS {
            return Err(AppError::Validation(
                "el peso simulado debe estar entre 1 g y 1,000,000 g",
            ));
        }
        let whole = self.grams / 1000;
        let rem = self.grams % 1000;
        Ok(ScaleReading {
            grams: self.grams,
            stable: true,
            raw: format!("MOCK {whole}.{rem:03} kg"),
            driver: ScaleDriver::Mock,
            simulated: true,
        })
    }
}

/// Reads scale configuration from the `settings` table.
pub fn load_config(conn: &Connection) -> AppResult<ScaleConfig> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings WHERE key LIKE 'scale_%'")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut map = HashMap::new();
    for row in rows {
        let (key, value) = row?;
        map.insert(key, value);
    }

    let defaults = ScaleConfig::default();
    let baud_rate = map
        .get(KEY_SCALE_BAUD_RATE)
        .and_then(|v| v.parse::<u32>().ok())
        .filter(|rate| VALID_BAUD_RATES.contains(rate))
        .unwrap_or(defaults.baud_rate);
    let mock_grams = map
        .get(KEY_SCALE_MOCK_GRAMS)
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&g| g > 0 && g <= parser::MAX_WEIGHT_GRAMS)
        .unwrap_or(defaults.mock_grams);

    Ok(ScaleConfig {
        driver: map
            .get(KEY_SCALE_DRIVER)
            .map(|v| ScaleDriver::parse(v))
            .unwrap_or(defaults.driver),
        port_name: map.remove(KEY_SCALE_PORT).unwrap_or_default(),
        baud_rate,
        protocol: map
            .get(KEY_SCALE_PROTOCOL)
            .map(|v| ScaleProtocol::parse(v))
            .unwrap_or(defaults.protocol),
        mock_grams,
    })
}

fn validate_config(input: &ScaleConfig) -> AppResult<ScaleConfig> {
    let port_name = input.port_name.trim();
    if port_name.chars().count() > PORT_NAME_MAX_LEN {
        return Err(AppError::Validation(
            "el nombre del puerto serial es demasiado largo",
        ));
    }
    if input.driver == ScaleDriver::Serial && port_name.is_empty() {
        return Err(AppError::Validation(
            "selecciona o escribe el puerto serial (ej. COM1) para la báscula",
        ));
    }
    if !VALID_BAUD_RATES.contains(&input.baud_rate) {
        return Err(AppError::Validation(
            "velocidad de baudios inválida para la báscula",
        ));
    }
    if input.mock_grams <= 0 || input.mock_grams > parser::MAX_WEIGHT_GRAMS {
        return Err(AppError::Validation(
            "el peso simulado debe estar entre 1 g y 1,000,000 g",
        ));
    }

    Ok(ScaleConfig {
        driver: input.driver,
        port_name: port_name.to_owned(),
        baud_rate: input.baud_rate,
        protocol: input.protocol,
        mock_grams: input.mock_grams,
    })
}

/// Validates and persists scale configuration into `settings`.
pub fn save_config(conn: &mut Connection, input: &ScaleConfig) -> AppResult<ScaleConfig> {
    let clean = validate_config(input)?;
    let baud_str = clean.baud_rate.to_string();
    let grams_str = clean.mock_grams.to_string();

    let pairs: &[(&str, &str)] = &[
        (KEY_SCALE_DRIVER, clean.driver.as_str()),
        (KEY_SCALE_PORT, &clean.port_name),
        (KEY_SCALE_BAUD_RATE, &baud_str),
        (KEY_SCALE_PROTOCOL, clean.protocol.as_str()),
        (KEY_SCALE_MOCK_GRAMS, &grams_str),
    ];

    let tx = conn.transaction()?;
    for &(key, value) in pairs {
        tx.execute(
            "INSERT INTO settings (key, value, updated_at)
             VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            params![key, value],
        )?;
    }
    tx.commit()?;

    Ok(clean)
}

/// Reads the current weight using the configured [`Scale`] driver.
pub fn read_weight(config: &ScaleConfig) -> AppResult<ScaleReading> {
    match config.driver {
        ScaleDriver::Manual => ManualScale.read_weight(),
        ScaleDriver::Mock => MockScale::new(config.mock_grams).read_weight(),
        ScaleDriver::Serial => {
            SerialScale::new(config.port_name.clone(), config.baud_rate, config.protocol)
                .read_weight()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn loads_defaults_and_persists_scale_config() {
        let mut conn = db::open_in_memory().unwrap();
        let initial = load_config(&conn).unwrap();
        assert_eq!(initial, ScaleConfig::default());

        let updated = ScaleConfig {
            driver: ScaleDriver::Serial,
            port_name: "COM3".into(),
            baud_rate: 9600,
            protocol: ScaleProtocol::Torrey,
            mock_grams: 3450,
        };
        let saved = save_config(&mut conn, &updated).unwrap();
        assert_eq!(saved, updated);
        assert_eq!(load_config(&conn).unwrap(), updated);
    }

    #[test]
    fn validates_serial_port_baud_rate_and_mock_grams() {
        let mut conn = db::open_in_memory().unwrap();

        let missing_port = ScaleConfig {
            driver: ScaleDriver::Serial,
            port_name: "   ".into(),
            ..ScaleConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &missing_port),
            Err(AppError::Validation(_))
        ));

        let bad_baud = ScaleConfig {
            baud_rate: 12345,
            ..ScaleConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &bad_baud),
            Err(AppError::Validation(_))
        ));

        let bad_grams = ScaleConfig {
            mock_grams: 0,
            ..ScaleConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &bad_grams),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn mock_driver_reads_configured_grams_and_manual_driver_returns_error() {
        let mock_cfg = ScaleConfig {
            driver: ScaleDriver::Mock,
            mock_grams: 4250,
            ..ScaleConfig::default()
        };
        let reading = read_weight(&mock_cfg).unwrap();
        assert_eq!(reading.grams, 4250);
        assert!(reading.stable);
        assert!(reading.simulated);
        assert_eq!(reading.driver, ScaleDriver::Mock);

        let manual_cfg = ScaleConfig::default();
        assert!(matches!(
            read_weight(&manual_cfg),
            Err(AppError::Hardware(_))
        ));
    }
}
