//! Thermal receipt printer and cash drawer orchestration.
//!
//! Exposes the [`Printer`] trait with three drivers (`WindowsRaw`, `Network`,
//! `Mock`), settings persistence in SQLite `settings`, ticket printing, and
//! cash drawer triggers.

pub mod escpos;
pub mod mock;
pub mod network;
pub mod windows_raw;

use std::collections::HashMap;

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::cash::CashClosingDetail;
use crate::error::{AppError, AppResult};
use crate::orders::OrderDetail;
use crate::reports::ReportsSnapshot;

pub use mock::MockPrinter;
pub use network::NetworkPrinter;
pub use windows_raw::{WindowsRawPrinter, list_installed_printers};

pub const BUSINESS_NAME_MAX_LEN: usize = 80;
pub const BUSINESS_PHONE_MAX_LEN: usize = 30;
pub const BUSINESS_ADDRESS_MAX_LEN: usize = 160;
pub const TICKET_FOOTER_MAX_LEN: usize = 120;
pub const PRINTER_NAME_MAX_LEN: usize = 160;
pub const NETWORK_HOST_MAX_LEN: usize = 253;
pub const DEFAULT_NETWORK_PORT: u16 = 9100;
pub const DEFAULT_PAPER_WIDTH_MM: u16 = 80;

const KEY_BUSINESS_NAME: &str = "business_name";
const KEY_BUSINESS_PHONE: &str = "business_phone";
const KEY_BUSINESS_ADDRESS: &str = "business_address";
const KEY_TICKET_FOOTER: &str = "ticket_footer";
const KEY_PRINTER_DRIVER: &str = "printer_driver";
const KEY_PRINTER_WINDOWS_NAME: &str = "printer_windows_name";
const KEY_PRINTER_NETWORK_HOST: &str = "printer_network_host";
const KEY_PRINTER_NETWORK_PORT: &str = "printer_network_port";
const KEY_PRINTER_PAPER_WIDTH: &str = "printer_paper_width_mm";
const KEY_DRAWER_OPEN_ON_CASH: &str = "drawer_open_on_cash";

/// Device-independent interface for ESC/POS thermal printers and connected drawers.
pub trait Printer: Send + Sync {
    /// Sends a raw ESC/POS byte stream to the printer device.
    fn write_raw(&self, doc_name: &str, data: &[u8]) -> AppResult<()>;

    /// Sends the standard ESC/POS RJ11 cash drawer pulse (`ESC p`).
    fn open_drawer(&self) -> AppResult<()> {
        self.write_raw("Cash Drawer", escpos::CASH_DRAWER_KICK)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PrinterDriver {
    Mock,
    WindowsRaw,
    Network,
}

impl PrinterDriver {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mock => "mock",
            Self::WindowsRaw => "windows_raw",
            Self::Network => "network",
        }
    }

    pub fn label_es(self) -> &'static str {
        match self {
            Self::Mock => "Simulada (vista previa)",
            Self::WindowsRaw => "Windows (Spooler RAW)",
            Self::Network => "Red TCP/IP (ESC/POS)",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "windows_raw" => Self::WindowsRaw,
            "network" => Self::Network,
            _ => Self::Mock,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderTicketKind {
    Customer,
    Bag,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TicketKind {
    Customer,
    Bag,
    Test,
    Report,
    CashClosing,
}

impl From<OrderTicketKind> for TicketKind {
    fn from(value: OrderTicketKind) -> Self {
        match value {
            OrderTicketKind::Customer => Self::Customer,
            OrderTicketKind::Bag => Self::Bag,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterConfig {
    pub business_name: String,
    pub business_phone: String,
    pub business_address: String,
    pub ticket_footer: String,
    pub driver: PrinterDriver,
    pub windows_printer_name: String,
    pub network_host: String,
    pub network_port: u16,
    pub paper_width_mm: u16,
    pub drawer_open_on_cash: bool,
}

impl Default for PrinterConfig {
    fn default() -> Self {
        Self {
            business_name: "Lavandería \"Luz Estela\"".into(),
            business_phone: "951 248-75-99".into(),
            business_address: String::new(),
            ticket_footer: "Recolección y entregas a domicilio · Gracias por su preferencia".into(),
            driver: PrinterDriver::Mock,
            windows_printer_name: String::new(),
            network_host: String::new(),
            network_port: DEFAULT_NETWORK_PORT,
            paper_width_mm: DEFAULT_PAPER_WIDTH_MM,
            drawer_open_on_cash: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintTicketResult {
    pub driver: PrinterDriver,
    pub kind: TicketKind,
    pub folio: Option<String>,
    pub reprint: bool,
    pub simulated: bool,
    pub paper_width_mm: u16,
    pub preview: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawerStatus {
    pub opened: bool,
    pub driver: PrinterDriver,
    pub simulated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Reads printer and receipt configuration from the `settings` table.
pub fn load_config(conn: &Connection) -> AppResult<PrinterConfig> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut map = HashMap::new();
    for row in rows {
        let (key, value) = row?;
        map.insert(key, value);
    }

    let defaults = PrinterConfig::default();
    let paper_width_mm = map
        .get(KEY_PRINTER_PAPER_WIDTH)
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|&w| w == 58 || w == 80)
        .unwrap_or(defaults.paper_width_mm);
    let network_port = map
        .get(KEY_PRINTER_NETWORK_PORT)
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|&p| p > 0)
        .unwrap_or(defaults.network_port);
    let drawer_open_on_cash = map
        .get(KEY_DRAWER_OPEN_ON_CASH)
        .map(|v| v != "false")
        .unwrap_or(defaults.drawer_open_on_cash);

    Ok(PrinterConfig {
        business_name: map
            .remove(KEY_BUSINESS_NAME)
            .filter(|v| !v.trim().is_empty())
            .unwrap_or(defaults.business_name),
        business_phone: map.remove(KEY_BUSINESS_PHONE).unwrap_or_default(),
        business_address: map.remove(KEY_BUSINESS_ADDRESS).unwrap_or_default(),
        ticket_footer: map
            .remove(KEY_TICKET_FOOTER)
            .unwrap_or(defaults.ticket_footer),
        driver: map
            .get(KEY_PRINTER_DRIVER)
            .map(|v| PrinterDriver::parse(v))
            .unwrap_or(defaults.driver),
        windows_printer_name: map.remove(KEY_PRINTER_WINDOWS_NAME).unwrap_or_default(),
        network_host: map.remove(KEY_PRINTER_NETWORK_HOST).unwrap_or_default(),
        network_port,
        paper_width_mm,
        drawer_open_on_cash,
    })
}

fn validate_config(input: &PrinterConfig) -> AppResult<PrinterConfig> {
    let business_name = input.business_name.trim();
    if business_name.is_empty() || business_name.chars().count() > BUSINESS_NAME_MAX_LEN {
        return Err(AppError::Validation(
            "business name must be 1 to 80 characters",
        ));
    }

    let business_phone = input.business_phone.trim();
    if business_phone.chars().count() > BUSINESS_PHONE_MAX_LEN {
        return Err(AppError::Validation(
            "business phone must be at most 30 characters",
        ));
    }

    let business_address = input.business_address.trim();
    if business_address.chars().count() > BUSINESS_ADDRESS_MAX_LEN {
        return Err(AppError::Validation(
            "business address must be at most 160 characters",
        ));
    }

    let ticket_footer = input.ticket_footer.trim();
    if ticket_footer.chars().count() > TICKET_FOOTER_MAX_LEN {
        return Err(AppError::Validation(
            "ticket footer must be at most 120 characters",
        ));
    }

    let windows_printer_name = input.windows_printer_name.trim();
    if windows_printer_name.chars().count() > PRINTER_NAME_MAX_LEN {
        return Err(AppError::Validation(
            "windows printer name must be at most 160 characters",
        ));
    }
    if input.driver == PrinterDriver::WindowsRaw && windows_printer_name.is_empty() {
        return Err(AppError::Validation(
            "windows printer name is required for WindowsRaw driver",
        ));
    }

    let network_host = input.network_host.trim();
    if network_host.chars().count() > NETWORK_HOST_MAX_LEN
        || network_host
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(AppError::Validation("invalid network printer host"));
    }
    if input.driver == PrinterDriver::Network && network_host.is_empty() {
        return Err(AppError::Validation(
            "network host is required for Network driver",
        ));
    }
    if input.network_port == 0 {
        return Err(AppError::Validation(
            "network port must be between 1 and 65535",
        ));
    }
    if input.paper_width_mm != 58 && input.paper_width_mm != 80 {
        return Err(AppError::Validation("paper width must be 58 or 80 mm"));
    }

    Ok(PrinterConfig {
        business_name: business_name.to_owned(),
        business_phone: business_phone.to_owned(),
        business_address: business_address.to_owned(),
        ticket_footer: ticket_footer.to_owned(),
        driver: input.driver,
        windows_printer_name: windows_printer_name.to_owned(),
        network_host: network_host.to_owned(),
        network_port: input.network_port,
        paper_width_mm: input.paper_width_mm,
        drawer_open_on_cash: input.drawer_open_on_cash,
    })
}

/// Validates and persists printer and receipt settings into SQLite.
pub fn save_config(conn: &mut Connection, input: &PrinterConfig) -> AppResult<PrinterConfig> {
    let normalized = validate_config(input)?;
    let port_str = normalized.network_port.to_string();
    let paper_str = normalized.paper_width_mm.to_string();
    let drawer_str = if normalized.drawer_open_on_cash {
        "true"
    } else {
        "false"
    };

    let pairs: [(&str, &str); 10] = [
        (KEY_BUSINESS_NAME, &normalized.business_name),
        (KEY_BUSINESS_PHONE, &normalized.business_phone),
        (KEY_BUSINESS_ADDRESS, &normalized.business_address),
        (KEY_TICKET_FOOTER, &normalized.ticket_footer),
        (KEY_PRINTER_DRIVER, normalized.driver.as_str()),
        (KEY_PRINTER_WINDOWS_NAME, &normalized.windows_printer_name),
        (KEY_PRINTER_NETWORK_HOST, &normalized.network_host),
        (KEY_PRINTER_NETWORK_PORT, &port_str),
        (KEY_PRINTER_PAPER_WIDTH, &paper_str),
        (KEY_DRAWER_OPEN_ON_CASH, drawer_str),
    ];

    let tx = conn.transaction()?;
    for (key, value) in pairs {
        tx.execute(
            "INSERT INTO settings (key, value, updated_at)
             VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ON CONFLICT(key) DO UPDATE SET
                 value = excluded.value,
                 updated_at = excluded.updated_at",
            params![key, value],
        )?;
    }
    tx.commit()?;
    Ok(normalized)
}

fn dispatch_raw(
    config: &PrinterConfig,
    mock: &MockPrinter,
    doc_name: &str,
    data: &[u8],
) -> AppResult<()> {
    match config.driver {
        PrinterDriver::Mock => mock.write_raw(doc_name, data),
        PrinterDriver::WindowsRaw => {
            if config.windows_printer_name.trim().is_empty() {
                return Err(AppError::Hardware(
                    "no Windows printer is configured".into(),
                ));
            }
            WindowsRawPrinter::new(config.windows_printer_name.clone()).write_raw(doc_name, data)
        }
        PrinterDriver::Network => {
            if config.network_host.trim().is_empty() {
                return Err(AppError::Hardware(
                    "no network printer host is configured".into(),
                ));
            }
            NetworkPrinter::new(config.network_host.clone(), config.network_port)
                .write_raw(doc_name, data)
        }
    }
}

fn dispatch_drawer(config: &PrinterConfig, mock: &MockPrinter) -> AppResult<()> {
    match config.driver {
        PrinterDriver::Mock => mock.open_drawer(),
        PrinterDriver::WindowsRaw => {
            if config.windows_printer_name.trim().is_empty() {
                return Err(AppError::Hardware(
                    "no Windows printer is configured".into(),
                ));
            }
            WindowsRawPrinter::new(config.windows_printer_name.clone()).open_drawer()
        }
        PrinterDriver::Network => {
            if config.network_host.trim().is_empty() {
                return Err(AppError::Hardware(
                    "no network printer host is configured".into(),
                ));
            }
            NetworkPrinter::new(config.network_host.clone(), config.network_port).open_drawer()
        }
    }
}

/// Renders and sends an order ticket (customer receipt or bag tag) to the active driver.
pub fn print_order_ticket(
    config: &PrinterConfig,
    order: &OrderDetail,
    kind: OrderTicketKind,
    reprint: bool,
    mock: &MockPrinter,
) -> AppResult<PrintTicketResult> {
    let rendered = match kind {
        OrderTicketKind::Customer => escpos::render_customer_ticket(config, order, reprint),
        OrderTicketKind::Bag => escpos::render_bag_ticket(config, order, reprint),
    };
    let doc_name = match kind {
        OrderTicketKind::Customer => format!("Ticket {}", order.summary.folio),
        OrderTicketKind::Bag => format!("Bolsa {}", order.summary.folio),
    };
    dispatch_raw(config, mock, &doc_name, &rendered.bytes)?;

    Ok(PrintTicketResult {
        driver: config.driver,
        kind: kind.into(),
        folio: Some(order.summary.folio.clone()),
        reprint,
        simulated: config.driver == PrinterDriver::Mock,
        paper_width_mm: config.paper_width_mm,
        preview: rendered.preview,
    })
}

/// Renders and sends a hardware verification ticket to the active driver.
pub fn print_test_ticket(
    config: &PrinterConfig,
    mock: &MockPrinter,
) -> AppResult<PrintTicketResult> {
    let rendered = escpos::render_test_ticket(config);
    dispatch_raw(config, mock, "Lavanderia POS - Prueba", &rendered.bytes)?;

    Ok(PrintTicketResult {
        driver: config.driver,
        kind: TicketKind::Test,
        folio: None,
        reprint: false,
        simulated: config.driver == PrinterDriver::Mock,
        paper_width_mm: config.paper_width_mm,
        preview: rendered.preview,
    })
}

/// Renders and sends a sales summary report ticket to the active driver.
pub fn print_sales_report(
    config: &PrinterConfig,
    report: &ReportsSnapshot,
    mock: &MockPrinter,
) -> AppResult<PrintTicketResult> {
    let rendered = escpos::render_sales_report_ticket(config, report);
    let doc_name = format!("Reporte {} a {}", report.from_date, report.to_date);
    dispatch_raw(config, mock, &doc_name, &rendered.bytes)?;

    Ok(PrintTicketResult {
        driver: config.driver,
        kind: TicketKind::Report,
        folio: None,
        reprint: false,
        simulated: config.driver == PrinterDriver::Mock,
        paper_width_mm: config.paper_width_mm,
        preview: rendered.preview,
    })
}

/// Renders and sends a cash register closing (corte de caja) ticket to the active driver.
pub fn print_cash_closing(
    config: &PrinterConfig,
    detail: &CashClosingDetail,
    reprint: bool,
    mock: &MockPrinter,
) -> AppResult<PrintTicketResult> {
    let rendered = escpos::render_cash_closing_ticket(config, detail, reprint);
    let folio = format!("CORTE-{:04}", detail.closing.id);
    let doc_name = format!("Corte de caja {folio}");
    dispatch_raw(config, mock, &doc_name, &rendered.bytes)?;

    Ok(PrintTicketResult {
        driver: config.driver,
        kind: TicketKind::CashClosing,
        folio: Some(folio),
        reprint,
        simulated: config.driver == PrinterDriver::Mock,
        paper_width_mm: config.paper_width_mm,
        preview: rendered.preview,
    })
}

/// Triggers the cash drawer pulse (`ESC p`) via the configured printer.
pub fn open_drawer(config: &PrinterConfig, mock: &MockPrinter) -> AppResult<DrawerStatus> {
    dispatch_drawer(config, mock)?;
    Ok(DrawerStatus {
        opened: true,
        driver: config.driver,
        simulated: config.driver == PrinterDriver::Mock,
        error: None,
    })
}

/// Attempts to open the cash drawer after a committed cash payment.
///
/// Never fails the payment: if the drawer command returns an error, it is
/// captured in [`DrawerStatus::error`] so the UI can warn the operator.
pub fn try_open_drawer_for_cash_payment(
    config: &PrinterConfig,
    mock: &MockPrinter,
) -> Option<DrawerStatus> {
    if !config.drawer_open_on_cash {
        return None;
    }
    match open_drawer(config, mock) {
        Ok(status) => Some(status),
        Err(err) => Some(DrawerStatus {
            opened: false,
            driver: config.driver,
            simulated: config.driver == PrinterDriver::Mock,
            error: Some(err.to_string()),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::customers::{self, CustomerInput};
    use crate::db;
    use crate::orders::{self, CreateOrderInput, OrderItemInput};
    use crate::services::{self, PricingType, ServiceInput};

    fn sample_order_in_db() -> (Connection, OrderDetail) {
        let mut conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO users (name, pin_hash, role) VALUES ('Ana', 'hash', 'admin')",
            [],
        )
        .unwrap();
        let user_id = conn.last_insert_rowid();
        let customer = customers::create(
            &conn,
            &CustomerInput {
                name: "Carlos Ruiz".into(),
                phone: "5511223344".into(),
                notes: String::new(),
            },
        )
        .unwrap();
        let svc = services::create(
            &conn,
            &ServiceInput {
                name: "Lavado y secado".into(),
                pricing_type: PricingType::Kg,
                price_cents: 3000,
            },
        )
        .unwrap();
        let order = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: customer.id,
                items: vec![OrderItemInput {
                    service_id: svc.id,
                    quantity_or_grams: 2000,
                }],
                due_at: None,
                notes: "Doblar camisas".into(),
                initial_payment: None,
            },
        )
        .unwrap();
        (conn, order)
    }

    #[test]
    fn loads_defaults_and_persists_printer_config() {
        let mut conn = db::open_in_memory().unwrap();
        let initial = load_config(&conn).unwrap();
        assert_eq!(initial.business_name, "Lavandería \"Luz Estela\"");
        assert_eq!(initial.business_phone, "951 248-75-99");
        assert_eq!(initial.driver, PrinterDriver::Mock);
        assert_eq!(initial.paper_width_mm, 80);
        assert!(initial.drawer_open_on_cash);

        let updated = save_config(
            &mut conn,
            &PrinterConfig {
                business_name: "  Lavandería Norte  ".into(),
                business_phone: " 5550001111 ".into(),
                business_address: " Calle 1 ".into(),
                ticket_footer: " Vuelva pronto ".into(),
                driver: PrinterDriver::Network,
                windows_printer_name: String::new(),
                network_host: " 192.168.1.50 ".into(),
                network_port: 9100,
                paper_width_mm: 58,
                drawer_open_on_cash: false,
            },
        )
        .unwrap();

        assert_eq!(updated.business_name, "Lavandería Norte");
        assert_eq!(updated.network_host, "192.168.1.50");
        assert_eq!(updated.paper_width_mm, 58);
        assert!(!updated.drawer_open_on_cash);

        let reloaded = load_config(&conn).unwrap();
        assert_eq!(reloaded, updated);
    }

    #[test]
    fn validates_driver_specific_requirements() {
        let mut conn = db::open_in_memory().unwrap();
        let mut cfg = PrinterConfig {
            driver: PrinterDriver::WindowsRaw,
            ..Default::default()
        };
        assert!(matches!(
            save_config(&mut conn, &cfg),
            Err(AppError::Validation(_))
        ));

        cfg.driver = PrinterDriver::Network;
        cfg.network_host = String::new();
        assert!(matches!(
            save_config(&mut conn, &cfg),
            Err(AppError::Validation(_))
        ));

        cfg.network_host = "192.168.1.50".into();
        cfg.paper_width_mm = 70;
        assert!(matches!(
            save_config(&mut conn, &cfg),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn mock_printer_records_customer_bag_and_drawer_jobs() {
        let (conn, order) = sample_order_in_db();
        let cfg = load_config(&conn).unwrap();
        let mock = MockPrinter::new();

        let customer =
            print_order_ticket(&cfg, &order, OrderTicketKind::Customer, false, &mock).unwrap();
        assert!(customer.simulated);
        assert!(!customer.reprint);
        assert_eq!(customer.folio.as_deref(), Some("ORD-0001"));
        assert!(customer.preview.contains("ORD-0001"));

        let bag = print_order_ticket(&cfg, &order, OrderTicketKind::Bag, true, &mock).unwrap();
        assert!(bag.reprint);
        assert!(bag.preview.contains("ETIQUETA DE BOLSA"));
        assert!(bag.preview.contains("REIMPRESIÓN"));

        let drawer = open_drawer(&cfg, &mock).unwrap();
        assert!(drawer.opened);
        assert!(drawer.simulated);
        assert!(drawer.error.is_none());

        let jobs = mock.jobs();
        assert_eq!(jobs.len(), 3);
        assert_eq!(jobs[2].bytes, escpos::CASH_DRAWER_KICK);
    }

    #[test]
    fn cash_payment_drawer_helper_respects_config_and_never_panics() {
        let mock = MockPrinter::new();
        let mut cfg = PrinterConfig {
            drawer_open_on_cash: false,
            ..Default::default()
        };
        assert!(try_open_drawer_for_cash_payment(&cfg, &mock).is_none());

        cfg.drawer_open_on_cash = true;
        let status = try_open_drawer_for_cash_payment(&cfg, &mock).unwrap();
        assert!(status.opened);
        assert!(status.simulated);

        // Unreachable network printer returns a captured warning rather than failing the payment
        cfg.driver = PrinterDriver::Network;
        cfg.network_host = "127.0.0.1".into();
        cfg.network_port = 1;
        let failed = try_open_drawer_for_cash_payment(&cfg, &mock).unwrap();
        assert!(!failed.opened);
        assert!(failed.error.is_some());
    }
}
