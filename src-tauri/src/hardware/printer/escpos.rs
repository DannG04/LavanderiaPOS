//! ESC/POS thermal ticket builder and text preview generator.
//!
//! Generates both raw ESC/POS bytes (with CP850 Spanish character encoding)
//! and an aligned UTF-8 plain-text preview for the `Mock` printer driver.

use chrono::{DateTime, Local};

use crate::cash::{CashClosingDetail, CashMovementType};
use crate::orders::{OrderDetail, OrderStatus, PaymentMethod};
use crate::reports::ReportsSnapshot;
use crate::services::PricingType;

use super::PrinterConfig;

/// `ESC @` — initialize printer and clear print buffer.
pub const INIT: &[u8] = &[0x1B, 0x40];

/// `ESC t 2` — select PC850 (Multilingual) code page for Spanish accents.
pub const CODEPAGE_CP850: &[u8] = &[0x1B, 0x74, 0x02];

/// `ESC p 0 25 250` — trigger RJ11 cash drawer on pin 2 (50 ms on / 500 ms off).
pub const CASH_DRAWER_KICK: &[u8] = &[0x1B, 0x70, 0x00, 0x19, 0xFA];

/// Explicit trailing blank line feeds emitted before cutting so thermal printers
/// (both auto-cutter and manual tear-bar models) advance ~20 mm past the last line
/// without clipping footer text.
pub const FEED_BEFORE_CUT: &[u8] = b"\n\n\n\n\n";

/// `GS V 66 3` — advance to cutting position (+3 motion units) and perform partial paper cut.
pub const PARTIAL_CUT: &[u8] = &[0x1D, 0x56, 0x42, 0x03];

/// `GS v 0` raster header for the 200×200 px (25 bytes/row) monochrome logo.
pub const LOGO_RASTER_HEADER: &[u8] = &[0x1D, 0x76, 0x30, 0x00, 25, 0, 200, 0];

/// Pre-rasterized 1-bit monochrome bitmap (25 × 200 = 5000 bytes, MSB first).
const LOGO_RASTER_DATA: &[u8] = include_bytes!("logo_raster.bin");

const ALIGN_LEFT: &[u8] = &[0x1B, 0x61, 0x00];
const ALIGN_CENTER: &[u8] = &[0x1B, 0x61, 0x01];
const BOLD_ON: &[u8] = &[0x1B, 0x45, 0x01];
const BOLD_OFF: &[u8] = &[0x1B, 0x45, 0x00];
const SIZE_NORMAL: &[u8] = &[0x1D, 0x21, 0x00];
const SIZE_DOUBLE_HEIGHT: &[u8] = &[0x1D, 0x21, 0x01];
const SIZE_DOUBLE_BOTH: &[u8] = &[0x1D, 0x21, 0x11];

/// Rendered receipt output containing raw ESC/POS bytes and a readable preview.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedTicket {
    pub bytes: Vec<u8>,
    pub preview: String,
}

/// Returns printable character columns for standard 58 mm or 80 mm paper rolls.
pub fn columns_for_paper_width(paper_width_mm: u16) -> usize {
    match paper_width_mm {
        58 => 32,
        _ => 48,
    }
}

/// Encodes UTF-8 text into CP850 bytes for ESC/POS thermal printers, with ASCII fallback.
pub fn encode_cp850(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    for ch in text.chars() {
        let byte = match ch {
            '\n' => b'\n',
            '\r' => b'\r',
            c if c.is_ascii() => c as u8,
            'á' => 0xA0,
            'é' => 0x82,
            'í' => 0xA1,
            'ó' => 0xA2,
            'ú' => 0xA3,
            'Á' => 0xB5,
            'É' => 0x90,
            'Í' => 0xD6,
            'Ó' => 0xE0,
            'Ú' => 0xE9,
            'ñ' => 0xA4,
            'Ñ' => 0xA5,
            'ü' => 0x81,
            'Ü' => 0x9A,
            '¿' => 0xA8,
            '¡' => 0xAD,
            '°' => 0xF8,
            '×' => b'x',
            '—' | '–' => b'-',
            '·' => b'-',
            _ => b'?',
        };
        out.push(byte);
    }
    out
}

/// Formats integer cents as Mexican pesos (`$123.45`) using exact integer math.
pub fn format_cents_mxn(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    let pesos = abs / 100;
    let rem = abs % 100;
    format!("{sign}${pesos}.{rem:02}")
}

/// Formats integer grams as kilograms (`2.5 kg`) or grams (`750 g`).
pub fn format_weight_grams(grams: i64) -> String {
    if grams < 1000 {
        return format!("{grams} g");
    }
    let kg = grams / 1000;
    let rem = grams % 1000;
    if rem == 0 {
        format!("{kg} kg")
    } else {
        let frac = format!("{rem:03}");
        let trimmed = frac.trim_end_matches('0');
        format!("{kg}.{trimmed} kg")
    }
}

fn format_quantity(pricing_type: PricingType, quantity_or_grams: i64) -> String {
    match pricing_type {
        PricingType::Kg => format_weight_grams(quantity_or_grams),
        PricingType::Piece => {
            if quantity_or_grams == 1 {
                "1 pza".to_owned()
            } else {
                format!("{quantity_or_grams} pzas")
            }
        }
    }
}

fn unit_short(pricing_type: PricingType) -> &'static str {
    match pricing_type {
        PricingType::Kg => "kg",
        PricingType::Piece => "pza",
    }
}

fn status_label_es(status: OrderStatus) -> &'static str {
    match status {
        OrderStatus::Received => "Recibida",
        OrderStatus::InProgress => "En proceso",
        OrderStatus::Ready => "Lista",
        OrderStatus::Delivered => "Entregada",
    }
}

fn payment_method_label_es(method: PaymentMethod) -> &'static str {
    match method {
        PaymentMethod::Cash => "Efectivo",
        PaymentMethod::Card => "Tarjeta",
        PaymentMethod::Transfer => "Transferencia",
    }
}

fn format_timestamp_local(iso: &str) -> String {
    match DateTime::parse_from_rfc3339(iso) {
        Ok(dt) => dt
            .with_timezone(&Local)
            .format("%d/%m/%Y %H:%M")
            .to_string(),
        Err(_) => iso.to_owned(),
    }
}

struct TicketBuilder {
    cols: usize,
    bytes: Vec<u8>,
    lines: Vec<String>,
}

impl TicketBuilder {
    fn new(paper_width_mm: u16) -> Self {
        let mut bytes = Vec::with_capacity(512);
        bytes.extend_from_slice(INIT);
        bytes.extend_from_slice(CODEPAGE_CP850);
        Self {
            cols: columns_for_paper_width(paper_width_mm),
            bytes,
            lines: Vec::new(),
        }
    }

    fn center_text(&mut self, text: &str, bold: bool, size: &[u8]) {
        self.bytes.extend_from_slice(ALIGN_CENTER);
        if bold {
            self.bytes.extend_from_slice(BOLD_ON);
        }
        self.bytes.extend_from_slice(size);

        let effective_cols = if size == SIZE_DOUBLE_BOTH {
            (self.cols / 2).max(1)
        } else {
            self.cols
        };

        for wrapped in wrap_text(text, effective_cols) {
            self.bytes.extend_from_slice(&encode_cp850(&wrapped));
            self.bytes.push(b'\n');
            self.lines.push(center_line(&wrapped, self.cols));
        }

        if size != SIZE_NORMAL {
            self.bytes.extend_from_slice(SIZE_NORMAL);
        }
        if bold {
            self.bytes.extend_from_slice(BOLD_OFF);
        }
        self.bytes.extend_from_slice(ALIGN_LEFT);
    }

    fn left_text(&mut self, text: &str, bold: bool) {
        self.bytes.extend_from_slice(ALIGN_LEFT);
        if bold {
            self.bytes.extend_from_slice(BOLD_ON);
        }
        for wrapped in wrap_text(text, self.cols) {
            self.bytes.extend_from_slice(&encode_cp850(&wrapped));
            self.bytes.push(b'\n');
            self.lines.push(wrapped);
        }
        if bold {
            self.bytes.extend_from_slice(BOLD_OFF);
        }
    }

    fn left_right(&mut self, left: &str, right: &str, bold: bool) {
        self.bytes.extend_from_slice(ALIGN_LEFT);
        if bold {
            self.bytes.extend_from_slice(BOLD_ON);
        }
        let formatted = format_columns(left, right, self.cols);
        self.bytes.extend_from_slice(&encode_cp850(&formatted));
        self.bytes.push(b'\n');
        self.lines.push(formatted);
        if bold {
            self.bytes.extend_from_slice(BOLD_OFF);
        }
    }

    fn rule(&mut self, ch: char) {
        let line: String = std::iter::repeat_n(ch, self.cols).collect();
        self.bytes.extend_from_slice(ALIGN_LEFT);
        self.bytes.extend_from_slice(&encode_cp850(&line));
        self.bytes.push(b'\n');
        self.lines.push(line);
    }

    fn blank(&mut self) {
        self.bytes.push(b'\n');
        self.lines.push(String::new());
    }

    fn logo(&mut self) {
        self.bytes.extend_from_slice(ALIGN_CENTER);
        self.bytes.extend_from_slice(LOGO_RASTER_HEADER);
        self.bytes.extend_from_slice(LOGO_RASTER_DATA);
        self.bytes.push(b'\n');
        self.bytes.extend_from_slice(ALIGN_LEFT);
    }

    fn finish(mut self) -> RenderedTicket {
        self.bytes.extend_from_slice(FEED_BEFORE_CUT);
        self.bytes.extend_from_slice(PARTIAL_CUT);
        RenderedTicket {
            bytes: self.bytes,
            preview: self.lines.join("\n"),
        }
    }
}

fn center_line(text: &str, width: usize) -> String {
    let len = text.chars().count();
    if len >= width {
        return text.to_owned();
    }
    let pad = (width - len) / 2;
    format!("{}{text}", " ".repeat(pad))
}

fn format_columns(left: &str, right: &str, width: usize) -> String {
    let left_len = left.chars().count();
    let right_len = right.chars().count();
    if left_len + right_len < width {
        let spaces = width - left_len - right_len;
        format!("{left}{}{right}", " ".repeat(spaces))
    } else if right_len + 2 < width {
        let max_left = width - right_len - 1;
        let truncated: String = left.chars().take(max_left).collect();
        format!("{truncated} {right}")
    } else {
        format!("{left} {right}")
    }
}

fn wrap_text(text: &str, max_cols: usize) -> Vec<String> {
    let max_cols = max_cols.max(1);
    let mut result = Vec::new();
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut current = String::new();
        let mut current_len = 0usize;
        for word in trimmed.split_whitespace() {
            let word_len = word.chars().count();
            if current_len == 0 {
                if word_len <= max_cols {
                    current.push_str(word);
                    current_len = word_len;
                } else {
                    for chunk in split_long_word(word, max_cols) {
                        result.push(chunk);
                    }
                }
            } else if current_len + 1 + word_len <= max_cols {
                current.push(' ');
                current.push_str(word);
                current_len += 1 + word_len;
            } else {
                result.push(std::mem::take(&mut current));
                current_len = 0;
                if word_len <= max_cols {
                    current.push_str(word);
                    current_len = word_len;
                } else {
                    for chunk in split_long_word(word, max_cols) {
                        result.push(chunk);
                    }
                }
            }
        }
        if !current.is_empty() {
            result.push(current);
        }
    }
    if result.is_empty() {
        result.push(String::new());
    }
    result
}

fn split_long_word(word: &str, max_cols: usize) -> Vec<String> {
    let chars: Vec<char> = word.chars().collect();
    chars
        .chunks(max_cols)
        .map(|chunk| chunk.iter().collect())
        .collect()
}

/// Renders the customer receipt ticket (with prices, payments, and balance).
pub fn render_customer_ticket(
    config: &PrinterConfig,
    order: &OrderDetail,
    reprint: bool,
) -> RenderedTicket {
    let mut b = TicketBuilder::new(config.paper_width_mm);

    b.logo();
    b.center_text(&config.business_name, true, SIZE_DOUBLE_HEIGHT);
    if !config.business_address.is_empty() {
        b.center_text(&config.business_address, false, SIZE_NORMAL);
    }
    if !config.business_phone.is_empty() {
        b.center_text(
            &format!("Tel: {}", config.business_phone),
            false,
            SIZE_NORMAL,
        );
    }
    if reprint {
        b.blank();
        b.center_text("*** REIMPRESIÓN ***", true, SIZE_NORMAL);
    }

    b.rule('=');
    b.center_text(&order.summary.folio, true, SIZE_DOUBLE_BOTH);
    b.left_right("Estado:", status_label_es(order.summary.status), false);
    b.left_right(
        "Fecha:",
        &format_timestamp_local(&order.summary.created_at),
        false,
    );
    if let Some(due_at) = &order.summary.due_at {
        b.left_right("Entrega:", &format_timestamp_local(due_at), true);
    }
    b.left_right("Atendió:", &order.summary.created_by_name, false);
    b.rule('-');

    b.left_text(&format!("Cliente: {}", order.summary.customer_name), true);
    if !order.summary.customer_phone.is_empty() {
        b.left_text(&format!("Tel: {}", order.summary.customer_phone), false);
    }
    b.rule('-');

    b.left_right("SERVICIO", "IMPORTE", true);
    for item in &order.items {
        b.left_text(&item.service_name, false);
        let detail = format!(
            "  {} x {} / {}",
            format_quantity(item.pricing_type, item.quantity_or_grams),
            format_cents_mxn(item.unit_price_cents),
            unit_short(item.pricing_type)
        );
        b.left_right(&detail, &format_cents_mxn(item.subtotal_cents), false);
    }
    b.rule('-');

    b.left_right("TOTAL", &format_cents_mxn(order.summary.total_cents), true);
    b.left_right("PAGADO", &format_cents_mxn(order.summary.paid_cents), false);
    if order.summary.balance_cents == 0 {
        b.left_right("SALDO", "PAGADA", true);
    } else {
        b.left_right(
            "SALDO PENDIENTE",
            &format_cents_mxn(order.summary.balance_cents),
            true,
        );
    }

    if !order.payments.is_empty() {
        b.rule('-');
        b.left_text("PAGOS REGISTRADOS", true);
        for payment in &order.payments {
            b.left_right(
                payment_method_label_es(payment.method),
                &format_cents_mxn(payment.amount_cents),
                false,
            );
        }
    }

    if !order.summary.notes.is_empty() {
        b.rule('-');
        b.left_text(&format!("Notas: {}", order.summary.notes), false);
    }

    b.rule('=');
    if !config.ticket_footer.is_empty() {
        b.center_text(&config.ticket_footer, false, SIZE_NORMAL);
        b.blank();
    }
    let footer_notice =
        if order.summary.status == OrderStatus::Delivered && order.summary.balance_cents > 0 {
            if config.paper_width_mm <= 58 {
                "Comprobante de\nsaldo pendiente"
            } else {
                "Comprobante de saldo pendiente"
            }
        } else if config.paper_width_mm <= 58 {
            "Conserve su ticket\npara recoger"
        } else {
            "Conserve su ticket para recoger"
        };
    b.center_text(footer_notice, true, SIZE_NORMAL);
    b.finish()
}

/// Renders the internal laundry bag tag (large folio, services/weights, and notes; no prices).
pub fn render_bag_ticket(
    config: &PrinterConfig,
    order: &OrderDetail,
    reprint: bool,
) -> RenderedTicket {
    let mut b = TicketBuilder::new(config.paper_width_mm);

    b.logo();
    b.center_text("ETIQUETA DE BOLSA", true, SIZE_DOUBLE_HEIGHT);
    if reprint {
        b.center_text("*** REIMPRESIÓN ***", true, SIZE_NORMAL);
    }
    b.rule('=');
    b.center_text(&order.summary.folio, true, SIZE_DOUBLE_BOTH);
    b.rule('=');

    b.left_text(&format!("Cliente: {}", order.summary.customer_name), true);
    if !order.summary.customer_phone.is_empty() {
        b.left_text(&format!("Tel: {}", order.summary.customer_phone), false);
    }
    if let Some(due_at) = &order.summary.due_at {
        b.left_right("ENTREGA:", &format_timestamp_local(due_at), true);
    }
    b.left_right(
        "Recibida:",
        &format_timestamp_local(&order.summary.created_at),
        false,
    );
    b.rule('-');

    b.left_text("SERVICIOS", true);
    for item in &order.items {
        b.left_right(
            &item.service_name,
            &format_quantity(item.pricing_type, item.quantity_or_grams),
            true,
        );
    }

    if !order.summary.notes.is_empty() {
        b.rule('-');
        b.left_text("INDICACIONES:", true);
        b.left_text(&order.summary.notes, false);
    }

    b.rule('=');
    b.left_right("Atendió:", &order.summary.created_by_name, false);
    b.finish()
}

/// Renders a printer verification ticket for hardware setup.
pub fn render_test_ticket(config: &PrinterConfig) -> RenderedTicket {
    let mut b = TicketBuilder::new(config.paper_width_mm);

    b.logo();
    b.center_text(&config.business_name, true, SIZE_DOUBLE_HEIGHT);
    b.center_text("PRUEBA DE IMPRESORA", true, SIZE_NORMAL);
    b.rule('=');
    b.left_right("Driver:", config.driver.label_es(), false);
    b.left_right("Papel:", &format!("{} mm", config.paper_width_mm), false);
    b.left_right(
        "Columnas:",
        &columns_for_paper_width(config.paper_width_mm).to_string(),
        false,
    );
    b.rule('-');
    b.left_text("Acentos: á é í ó ú ñ Ñ ¿ ¡ $", false);
    b.left_right("Izquierda", "Derecha", false);
    b.rule('=');
    if !config.ticket_footer.is_empty() {
        b.center_text(&config.ticket_footer, false, SIZE_NORMAL);
    }
    b.finish()
}

/// Renders an executive sales summary ticket for thermal printing or preview.
pub fn render_sales_report_ticket(
    config: &PrinterConfig,
    report: &ReportsSnapshot,
) -> RenderedTicket {
    let mut b = TicketBuilder::new(config.paper_width_mm);

    b.logo();
    b.center_text(&config.business_name, true, SIZE_DOUBLE_HEIGHT);
    b.center_text("RESUMEN DE VENTAS", true, SIZE_NORMAL);
    b.center_text(
        &format!("{} al {}", report.from_date, report.to_date),
        false,
        SIZE_NORMAL,
    );
    b.rule('=');

    b.left_right(
        "TOTAL COBRADO",
        &format_cents_mxn(report.summary.total_collected_cents),
        true,
    );
    b.left_right(
        "  Efectivo",
        &format_cents_mxn(report.summary.cash_cents),
        false,
    );
    b.left_right(
        "  Tarjeta",
        &format_cents_mxn(report.summary.card_cents),
        false,
    );
    b.left_right(
        "  Transferencia",
        &format_cents_mxn(report.summary.transfer_cents),
        false,
    );
    b.rule('-');

    b.left_right(
        "Órdenes recibidas",
        &report.summary.orders_created.to_string(),
        false,
    );
    b.left_right(
        "Facturado",
        &format_cents_mxn(report.summary.orders_billed_cents),
        false,
    );
    b.left_right(
        "Ticket promedio",
        &format_cents_mxn(report.summary.average_ticket_cents),
        false,
    );
    b.left_right(
        "Por cobrar total",
        &format_cents_mxn(report.operations.total_receivables_cents),
        true,
    );
    if report.operations.delivered_balance_cents > 0 {
        b.left_right(
            "  Fiado (entregadas)",
            &format_cents_mxn(report.operations.delivered_balance_cents),
            false,
        );
    }

    if !report.top_services.is_empty() {
        b.rule('-');
        b.left_text("SERVICIOS MÁS PEDIDOS", true);
        for svc in report.top_services.iter().take(5) {
            b.left_right(
                &svc.service_name,
                &format_cents_mxn(svc.total_revenue_cents),
                false,
            );
        }
    }

    b.rule('-');
    b.left_text("PRENDAS SIN RECOGER", true);
    b.left_right(
        "En resguardo",
        &report.unclaimed.stored_count.to_string(),
        false,
    );
    b.left_right(
        &format!("Rezagadas (+{} d)", report.unclaimed.threshold_days),
        &report.unclaimed.overdue_count.to_string(),
        report.unclaimed.overdue_count > 0,
    );
    b.left_right(
        "Saldo en anaquel",
        &format_cents_mxn(report.unclaimed.pending_balance_cents),
        false,
    );
    b.rule('=');
    b.center_text("Reporte generado por Lavandería POS", false, SIZE_NORMAL);
    b.finish()
}

/// Renders a daily cash register closing (corte de caja) ticket for thermal printing or preview.
pub fn render_cash_closing_ticket(
    config: &PrinterConfig,
    detail: &CashClosingDetail,
    reprint: bool,
) -> RenderedTicket {
    let c = &detail.closing;
    let mut b = TicketBuilder::new(config.paper_width_mm);

    b.logo();
    b.center_text(&config.business_name, true, SIZE_DOUBLE_HEIGHT);
    b.center_text("CORTE DE CAJA", true, SIZE_DOUBLE_HEIGHT);
    b.center_text(&format!("CORTE-{:04}", c.id), true, SIZE_NORMAL);
    if reprint {
        b.center_text("*** REIMPRESIÓN ***", true, SIZE_NORMAL);
    }
    b.rule('=');

    b.left_right(
        "Apertura:",
        &format_timestamp_local(&c.period_start_at),
        false,
    );
    b.left_right("Cierre:", &format_timestamp_local(&c.closed_at), false);
    b.left_right("Abrió:", &c.opened_by_name, false);
    b.left_right("Cerró:", &c.closed_by_name, false);
    b.rule('-');

    b.left_text("EFECTIVO EN CAJA", true);
    b.left_right("Fondo inicial", &format_cents_mxn(c.opening_cents), false);
    b.left_right(
        "Ventas efectivo",
        &format_cents_mxn(c.cash_sales_cents),
        false,
    );
    b.left_right("Entradas (+)", &format_cents_mxn(c.cash_in_cents), false);
    b.left_right("Salidas (-)", &format_cents_mxn(c.cash_out_cents), false);
    b.rule('-');
    b.left_right(
        "EFECTIVO ESPERADO",
        &format_cents_mxn(c.expected_cents),
        true,
    );
    b.left_right("EFECTIVO CONTADO", &format_cents_mxn(c.counted_cents), true);

    let (diff_label, diff_amount) = match c.difference_cents.cmp(&0) {
        std::cmp::Ordering::Equal => ("DIFERENCIA (CUADRA)", format_cents_mxn(0)),
        std::cmp::Ordering::Greater => (
            "SOBRANTE",
            format!("+{}", format_cents_mxn(c.difference_cents)),
        ),
        std::cmp::Ordering::Less => ("FALTANTE", format_cents_mxn(c.difference_cents)),
    };
    b.left_right(diff_label, &diff_amount, true);
    b.rule('-');

    let total_sales = c
        .cash_sales_cents
        .saturating_add(c.card_sales_cents)
        .saturating_add(c.transfer_sales_cents);
    b.left_text("RESUMEN DE VENTAS", true);
    b.left_right("  Efectivo", &format_cents_mxn(c.cash_sales_cents), false);
    b.left_right("  Tarjeta", &format_cents_mxn(c.card_sales_cents), false);
    b.left_right(
        "  Transferencia",
        &format_cents_mxn(c.transfer_sales_cents),
        false,
    );
    b.left_right("TOTAL COBRADO", &format_cents_mxn(total_sales), true);

    let manual_movements: Vec<_> = detail
        .movements
        .iter()
        .filter(|m| {
            matches!(
                m.movement_type,
                CashMovementType::In | CashMovementType::Out
            )
        })
        .collect();
    if !manual_movements.is_empty() {
        b.rule('-');
        b.left_text("MOVIMIENTOS DE EFECTIVO", true);
        for mv in manual_movements {
            let prefix = match mv.movement_type {
                CashMovementType::In => "+",
                CashMovementType::Out => "-",
                _ => "",
            };
            let amount = format!("{prefix}{}", format_cents_mxn(mv.amount_cents));
            b.left_right(&mv.reason, &amount, false);
        }
    }

    b.rule('-');
    b.left_right(
        "Aperturas manuales cajón",
        &c.drawer_open_count.to_string(),
        c.drawer_open_count > 0,
    );

    if !c.notes.is_empty() {
        b.rule('-');
        b.left_text(&format!("Notas: {}", c.notes), false);
    }

    b.rule('=');
    b.blank();
    b.center_text("______________________________", false, SIZE_NORMAL);
    b.center_text(&format!("Firma: {}", c.closed_by_name), false, SIZE_NORMAL);
    b.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardware::printer::PrinterDriver;
    use crate::orders::{OrderItem, OrderSummary, Payment};

    fn sample_config() -> PrinterConfig {
        PrinterConfig {
            business_name: "Lavandería Central".into(),
            business_phone: "5512345678".into(),
            business_address: "Av. Juárez 120".into(),
            ticket_footer: "Gracias por su preferencia".into(),
            driver: PrinterDriver::Mock,
            windows_printer_name: String::new(),
            network_host: String::new(),
            network_port: 9100,
            paper_width_mm: 80,
            drawer_open_on_cash: true,
        }
    }

    fn sample_order() -> OrderDetail {
        OrderDetail {
            summary: OrderSummary {
                id: 7,
                folio: "ORD-0007".into(),
                customer_id: 1,
                customer_name: "María López".into(),
                customer_phone: "5599887766".into(),
                status: OrderStatus::Received,
                total_cents: 19125,
                paid_cents: 5000,
                balance_cents: 14125,
                item_count: 2,
                due_at: Some("2026-06-16T18:00:00.000Z".into()),
                notes: "Sin suavizante".into(),
                created_by_name: "Ana".into(),
                created_at: "2026-06-15T12:00:00.000Z".into(),
                updated_at: "2026-06-15T12:00:00.000Z".into(),
            },
            items: vec![
                OrderItem {
                    id: 1,
                    service_id: 10,
                    service_name: "Lavado por kilo".into(),
                    pricing_type: PricingType::Kg,
                    quantity_or_grams: 2500,
                    unit_price_cents: 2850,
                    subtotal_cents: 7125,
                },
                OrderItem {
                    id: 2,
                    service_id: 11,
                    service_name: "Edredón".into(),
                    pricing_type: PricingType::Piece,
                    quantity_or_grams: 1,
                    unit_price_cents: 12000,
                    subtotal_cents: 12000,
                },
            ],
            payments: vec![Payment {
                id: 1,
                method: PaymentMethod::Cash,
                amount_cents: 5000,
                created_by_name: "Ana".into(),
                created_at: "2026-06-15T12:00:00.000Z".into(),
            }],
        }
    }

    #[test]
    fn encodes_spanish_cp850_characters() {
        assert_eq!(
            encode_cp850("ñÑáéíóú"),
            vec![0xA4, 0xA5, 0xA0, 0x82, 0xA1, 0xA2, 0xA3]
        );
        assert_eq!(
            encode_cp850("¿Hola!"),
            vec![0xA8, b'H', b'o', b'l', b'a', b'!']
        );
    }

    #[test]
    fn formats_cents_and_grams_using_integer_math() {
        assert_eq!(format_cents_mxn(0), "$0.00");
        assert_eq!(format_cents_mxn(19125), "$191.25");
        assert_eq!(format_cents_mxn(5), "$0.05");
        assert_eq!(format_weight_grams(750), "750 g");
        assert_eq!(format_weight_grams(2000), "2 kg");
        assert_eq!(format_weight_grams(2500), "2.5 kg");
        assert_eq!(format_weight_grams(1250), "1.25 kg");
    }

    #[test]
    fn renders_customer_ticket_with_escpos_framing_and_reprint_banner() {
        let cfg = sample_config();
        let order = sample_order();

        let original = render_customer_ticket(&cfg, &order, false);
        let expected_trailer = [FEED_BEFORE_CUT, PARTIAL_CUT].concat();
        assert!(original.bytes.starts_with(INIT));
        assert!(original.bytes.ends_with(&expected_trailer));
        assert_eq!(LOGO_RASTER_DATA.len(), 25 * 200);
        assert!(
            original
                .bytes
                .windows(LOGO_RASTER_HEADER.len())
                .any(|window| window == LOGO_RASTER_HEADER)
        );
        assert!(original.preview.contains("Lavandería Central"));
        assert!(original.preview.contains("ORD-0007"));
        assert!(original.preview.contains("María López"));
        assert!(original.preview.contains("$191.25"));
        assert!(original.preview.contains("$141.25"));
        assert!(original.preview.contains("Efectivo"));
        assert!(original.preview.contains("Conserve su ticket para recoger"));
        assert!(!original.preview.ends_with('\n'));
        assert!(!original.preview.contains("REIMPRESIÓN"));

        let bold_reminder = [
            ALIGN_CENTER,
            BOLD_ON,
            SIZE_NORMAL,
            b"Conserve su ticket para recoger\n",
            BOLD_OFF,
            ALIGN_LEFT,
        ]
        .concat();
        assert!(
            original
                .bytes
                .windows(bold_reminder.len())
                .any(|window| window == bold_reminder.as_slice())
        );

        let reprinted = render_customer_ticket(&cfg, &order, true);
        assert!(reprinted.preview.contains("*** REIMPRESIÓN ***"));

        let mut credit_order = order;
        credit_order.summary.status = OrderStatus::Delivered;
        let credit_ticket = render_customer_ticket(&cfg, &credit_order, false);
        assert!(
            credit_ticket
                .preview
                .contains("Comprobante de saldo pendiente")
        );
        assert!(
            !credit_ticket
                .preview
                .contains("Conserve su ticket para recoger")
        );
    }

    #[test]
    fn wraps_customer_pickup_reminder_cleanly_on_58mm_paper() {
        let mut cfg = sample_config();
        cfg.paper_width_mm = 58;
        let order = sample_order();

        let ticket = render_customer_ticket(&cfg, &order, false);
        let expected_trailer = [FEED_BEFORE_CUT, PARTIAL_CUT].concat();
        assert!(ticket.bytes.ends_with(&expected_trailer));
        assert!(ticket.preview.contains("Conserve su ticket"));
        assert!(ticket.preview.contains("para recoger"));
        for line in ticket.preview.lines() {
            assert!(
                line.chars().count() <= 32,
                "line exceeded 32 cols: '{line}'"
            );
        }
        let reminder_line = ticket
            .preview
            .lines()
            .find(|line| line.contains("Conserve su ticket"))
            .expect("pickup reminder line should be present");
        assert!(
            reminder_line.trim().chars().count() <= 20,
            "58mm pickup reminder should leave comfortable side margins: '{reminder_line}'"
        );
    }

    #[test]
    fn renders_bag_ticket_without_prices_and_highlights_notes() {
        let cfg = sample_config();
        let order = sample_order();
        let bag = render_bag_ticket(&cfg, &order, false);

        let expected_trailer = [FEED_BEFORE_CUT, PARTIAL_CUT].concat();
        assert!(bag.bytes.starts_with(INIT));
        assert!(bag.bytes.ends_with(&expected_trailer));
        assert!(bag.preview.contains("ETIQUETA DE BOLSA"));
        assert!(bag.preview.contains("ORD-0007"));
        assert!(bag.preview.contains("2.5 kg"));
        assert!(bag.preview.contains("1 pza"));
        assert!(bag.preview.contains("Sin suavizante"));
        assert!(!bag.preview.contains("$191.25"));
    }

    #[test]
    fn respects_58mm_column_width() {
        let mut cfg = sample_config();
        cfg.paper_width_mm = 58;
        let ticket = render_test_ticket(&cfg);
        assert!(ticket.preview.contains("58 mm"));
        assert!(ticket.preview.contains("32"));
        for line in ticket.preview.lines() {
            assert!(
                line.chars().count() <= 32,
                "line exceeded 32 cols: '{line}'"
            );
        }
    }

    #[test]
    fn renders_cash_closing_ticket_with_totals_movements_and_signature() {
        use crate::cash::{CashClosing, CashMovement};

        let cfg = sample_config();
        let detail = CashClosingDetail {
            closing: CashClosing {
                id: 3,
                period_start_at: "2026-06-15T14:00:00.000Z".into(),
                opening_cents: 50_000,
                cash_sales_cents: 120_000,
                card_sales_cents: 45_000,
                transfer_sales_cents: 30_000,
                cash_in_cents: 10_000,
                cash_out_cents: 25_000,
                expected_cents: 155_000,
                counted_cents: 154_500,
                difference_cents: -500,
                drawer_open_count: 2,
                notes: "Faltan 5 pesos".into(),
                opened_by_id: 1,
                opened_by_name: "Ana".into(),
                closed_by_id: 2,
                closed_by_name: "Luis".into(),
                closed_at: "2026-06-15T23:30:00.000Z".into(),
            },
            movements: vec![CashMovement {
                id: 10,
                movement_type: CashMovementType::Out,
                amount_cents: 25_000,
                reason: "Compra de detergente".into(),
                created_by_name: "Luis".into(),
                authorized_by_name: None,
                created_at: "2026-06-15T17:00:00.000Z".into(),
            }],
        };

        let rendered = render_cash_closing_ticket(&cfg, &detail, false);
        let expected_trailer = [FEED_BEFORE_CUT, PARTIAL_CUT].concat();
        assert!(rendered.bytes.starts_with(INIT));
        assert!(rendered.bytes.ends_with(&expected_trailer));
        assert!(rendered.preview.contains("CORTE DE CAJA"));
        assert!(rendered.preview.contains("CORTE-0003"));
        assert!(rendered.preview.contains("$1550.00"));
        assert!(rendered.preview.contains("$1545.00"));
        assert!(rendered.preview.contains("FALTANTE"));
        assert!(rendered.preview.contains("-$5.00"));
        assert!(rendered.preview.contains("Compra de detergente"));
        assert!(rendered.preview.contains("Firma: Luis"));
        assert!(!rendered.preview.contains("REIMPRESIÓN"));

        let reprinted = render_cash_closing_ticket(&cfg, &detail, true);
        assert!(reprinted.preview.contains("*** REIMPRESIÓN ***"));
    }
}
