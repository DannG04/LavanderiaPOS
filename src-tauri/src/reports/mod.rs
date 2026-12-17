//! Business reports and decision-making analytics.
//!
//! Covers:
//! - Daily sales with local-timezone bucketing and previous-period comparison
//! - Demand peaks by weekday and time of day
//! - Top requested services
//! - Top customers and inactive repeat customers to win back
//! - Receivables health, turnaround time, urgent due orders, and unclaimed storage
//!
//! All monetary values are integer cents (`i64`) and weights are integer grams (`i64`).

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, TimeZone, Timelike, Utc};
use rusqlite::Connection;
use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::inventory::{self, InventoryItem, StorageDisposition};
use crate::orders::{OrderStatus, PaymentMethod};
use crate::services::PricingType;

pub const MAX_REPORT_RANGE_DAYS: i64 = 366;
const MAX_UNCLAIMED_PREVIEW: usize = 10;
const MAX_TOP_CUSTOMERS: usize = 10;
const MAX_INACTIVE_CUSTOMERS: usize = 15;
const INACTIVE_CUSTOMER_MIN_ORDERS: i64 = 2;
const INACTIVE_CUSTOMER_DAYS: i64 = 30;
const MAX_URGENT_ORDERS: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesSummary {
    pub total_collected_cents: i64,
    pub cash_cents: i64,
    pub card_cents: i64,
    pub transfer_cents: i64,
    pub payment_count: i64,
    pub orders_created: i64,
    pub orders_billed_cents: i64,
    pub average_ticket_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySalesRow {
    pub date: String,
    pub total_cents: i64,
    pub cash_cents: i64,
    pub card_cents: i64,
    pub transfer_cents: i64,
    pub payment_count: i64,
    pub orders_created: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopServiceRow {
    pub service_id: i64,
    pub service_name: String,
    pub pricing_type: PricingType,
    pub order_count: i64,
    pub line_count: i64,
    pub total_quantity_or_grams: i64,
    pub total_revenue_cents: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TimeSlot {
    Morning,
    Midday,
    Afternoon,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekdayDemandRow {
    /// ISO weekday: 1 = Monday .. 7 = Sunday.
    pub weekday: u8,
    pub orders_count: i64,
    pub billed_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeSlotDemandRow {
    pub slot: TimeSlot,
    pub orders_count: i64,
    pub billed_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemandBreakdown {
    pub by_weekday: Vec<WeekdayDemandRow>,
    pub by_time_slot: Vec<TimeSlotDemandRow>,
    pub busiest_weekday: Option<u8>,
    pub slowest_weekday: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopCustomerRow {
    pub customer_id: i64,
    pub customer_name: String,
    pub customer_phone: String,
    pub order_count: i64,
    pub total_billed_cents: i64,
    pub pending_balance_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InactiveCustomerRow {
    pub customer_id: i64,
    pub customer_name: String,
    pub customer_phone: String,
    pub total_orders: i64,
    pub lifetime_billed_cents: i64,
    pub last_order_at: String,
    pub days_since_last_order: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerInsights {
    pub top_customers: Vec<TopCustomerRow>,
    pub inactive_customers: Vec<InactiveCustomerRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UrgentOrderRow {
    pub order_id: i64,
    pub folio: String,
    pub customer_name: String,
    pub customer_phone: String,
    pub status: OrderStatus,
    pub due_at: String,
    pub is_overdue: bool,
    pub balance_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationsHealth {
    pub in_progress_balance_cents: i64,
    pub ready_balance_cents: i64,
    pub delivered_balance_cents: i64,
    pub total_receivables_cents: i64,
    pub avg_turnaround_hours: Option<i64>,
    pub overdue_due_count: usize,
    pub due_today_count: usize,
    pub urgent_orders: Vec<UrgentOrderRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnclaimedSummary {
    pub threshold_days: u16,
    pub stored_count: usize,
    pub warning_count: usize,
    pub overdue_count: usize,
    pub total_value_cents: i64,
    pub pending_balance_cents: i64,
    pub oldest_items: Vec<InventoryItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsSnapshot {
    pub from_date: String,
    pub to_date: String,
    pub previous_from_date: String,
    pub previous_to_date: String,
    pub summary: SalesSummary,
    pub previous_summary: SalesSummary,
    pub daily_sales: Vec<DailySalesRow>,
    pub top_services: Vec<TopServiceRow>,
    pub demand: DemandBreakdown,
    pub customers: CustomerInsights,
    pub operations: OperationsHealth,
    pub unclaimed: UnclaimedSummary,
}

fn parse_date(raw: &str) -> AppResult<NaiveDate> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
        .map_err(|_| AppError::Validation("invalid report date (expected YYYY-MM-DD)"))
}

fn parse_payment_method(raw: &str) -> AppResult<PaymentMethod> {
    match raw {
        "cash" => Ok(PaymentMethod::Cash),
        "card" => Ok(PaymentMethod::Card),
        "transfer" => Ok(PaymentMethod::Transfer),
        other => Err(AppError::Internal(format!(
            "unknown payment method '{other}'"
        ))),
    }
}

fn parse_order_status(raw: &str) -> AppResult<OrderStatus> {
    match raw {
        "received" => Ok(OrderStatus::Received),
        "in_progress" => Ok(OrderStatus::InProgress),
        "ready" => Ok(OrderStatus::Ready),
        "delivered" => Ok(OrderStatus::Delivered),
        other => Err(AppError::Internal(format!(
            "unknown order status '{other}'"
        ))),
    }
}

fn slot_for_hour(hour: u32) -> TimeSlot {
    if hour < 12 {
        TimeSlot::Morning
    } else if hour < 16 {
        TimeSlot::Midday
    } else {
        TimeSlot::Afternoon
    }
}

/// Builds the full reports snapshot for `[from_date, to_date]` in the machine's local timezone.
pub fn get_reports(
    conn: &Connection,
    from_date: &str,
    to_date: &str,
) -> AppResult<ReportsSnapshot> {
    build_reports_in_tz(conn, from_date, to_date, &Local, Utc::now())
}

/// Timezone-parameterized implementation for deterministic testing across time zones.
pub fn build_reports_in_tz<Tz: TimeZone>(
    conn: &Connection,
    from_raw: &str,
    to_raw: &str,
    tz: &Tz,
    now_utc: DateTime<Utc>,
) -> AppResult<ReportsSnapshot> {
    let from = parse_date(from_raw)?;
    let to = parse_date(to_raw)?;
    if from > to {
        return Err(AppError::Validation(
            "start date must not be after end date",
        ));
    }
    let span_days = to.signed_duration_since(from).num_days() + 1;
    if span_days > MAX_REPORT_RANGE_DAYS {
        return Err(AppError::Validation("report range cannot exceed 366 days"));
    }

    let prev_to = from - Duration::days(1);
    let prev_from = prev_to - Duration::days(span_days - 1);
    let today_local = now_utc.with_timezone(tz).date_naive();

    // Seed continuous daily map for current period
    let mut daily_map: BTreeMap<NaiveDate, DailySalesRow> = BTreeMap::new();
    let mut cursor = from;
    while cursor <= to {
        daily_map.insert(
            cursor,
            DailySalesRow {
                date: cursor.format("%Y-%m-%d").to_string(),
                total_cents: 0,
                cash_cents: 0,
                card_cents: 0,
                transfer_cents: 0,
                payment_count: 0,
                orders_created: 0,
            },
        );
        cursor += Duration::days(1);
    }

    // 1. Payments collected in current & previous periods + paid_by_order map
    let mut cur_collected: i64 = 0;
    let mut cur_cash: i64 = 0;
    let mut cur_card: i64 = 0;
    let mut cur_transfer: i64 = 0;
    let mut cur_pay_count: i64 = 0;

    let mut prev_collected: i64 = 0;
    let mut prev_cash: i64 = 0;
    let mut prev_card: i64 = 0;
    let mut prev_transfer: i64 = 0;
    let mut prev_pay_count: i64 = 0;

    let mut paid_by_order: HashMap<i64, i64> = HashMap::new();

    let mut pay_stmt =
        conn.prepare("SELECT order_id, method, amount_cents, created_at FROM payments")?;
    let pay_rows = pay_stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;

    for row in pay_rows {
        let (order_id, method_raw, amount_cents, created_at) = row?;
        let paid_entry = paid_by_order.entry(order_id).or_insert(0);
        *paid_entry = paid_entry.saturating_add(amount_cents);

        let Ok(dt) = DateTime::parse_from_rfc3339(&created_at) else {
            continue;
        };
        let local_date = dt.with_timezone(tz).date_naive();
        let method = parse_payment_method(&method_raw)?;

        if local_date >= from && local_date <= to {
            cur_collected = cur_collected.saturating_add(amount_cents);
            cur_pay_count += 1;
            if let Some(day) = daily_map.get_mut(&local_date) {
                day.total_cents = day.total_cents.saturating_add(amount_cents);
                day.payment_count += 1;
                match method {
                    PaymentMethod::Cash => {
                        cur_cash = cur_cash.saturating_add(amount_cents);
                        day.cash_cents = day.cash_cents.saturating_add(amount_cents);
                    }
                    PaymentMethod::Card => {
                        cur_card = cur_card.saturating_add(amount_cents);
                        day.card_cents = day.card_cents.saturating_add(amount_cents);
                    }
                    PaymentMethod::Transfer => {
                        cur_transfer = cur_transfer.saturating_add(amount_cents);
                        day.transfer_cents = day.transfer_cents.saturating_add(amount_cents);
                    }
                }
            }
        } else if local_date >= prev_from && local_date <= prev_to {
            prev_collected = prev_collected.saturating_add(amount_cents);
            prev_pay_count += 1;
            match method {
                PaymentMethod::Cash => prev_cash = prev_cash.saturating_add(amount_cents),
                PaymentMethod::Card => prev_card = prev_card.saturating_add(amount_cents),
                PaymentMethod::Transfer => {
                    prev_transfer = prev_transfer.saturating_add(amount_cents)
                }
            }
        }
    }

    // 2. Scan orders once for period totals, demand peaks, top/inactive customers, turnaround & urgent due orders
    let mut orders_in_range: HashSet<i64> = HashSet::new();
    let mut cur_orders_created: i64 = 0;
    let mut cur_orders_billed: i64 = 0;
    let mut prev_orders_created: i64 = 0;
    let mut prev_orders_billed: i64 = 0;

    let mut weekday_orders = [0i64; 7];
    let mut weekday_billed = [0i64; 7];
    let mut slot_orders: HashMap<TimeSlot, (i64, i64)> = HashMap::from([
        (TimeSlot::Morning, (0, 0)),
        (TimeSlot::Midday, (0, 0)),
        (TimeSlot::Afternoon, (0, 0)),
    ]);

    struct PeriodCustomerAcc {
        customer_id: i64,
        customer_name: String,
        customer_phone: String,
        order_count: i64,
        total_billed_cents: i64,
        pending_balance_cents: i64,
    }
    struct LifetimeCustomerAcc {
        customer_id: i64,
        customer_name: String,
        customer_phone: String,
        active: bool,
        total_orders: i64,
        lifetime_billed_cents: i64,
        last_order_utc: DateTime<Utc>,
        last_order_iso: String,
    }

    let mut period_customers: HashMap<i64, PeriodCustomerAcc> = HashMap::new();
    let mut lifetime_customers: HashMap<i64, LifetimeCustomerAcc> = HashMap::new();

    let mut in_progress_balance_cents: i64 = 0;
    let mut delivered_balance_cents: i64 = 0;
    let mut turnaround_total_mins: i64 = 0;
    let mut turnaround_count: i64 = 0;
    let mut overdue_due_count: usize = 0;
    let mut due_today_count: usize = 0;
    let mut urgent_candidates: Vec<(DateTime<Utc>, UrgentOrderRow)> = Vec::new();

    let mut ord_stmt = conn.prepare(
        "SELECT o.id,
                o.folio,
                o.customer_id,
                c.name,
                c.phone,
                c.active,
                o.status,
                o.total_cents,
                o.due_at,
                o.created_at,
                o.ready_at
         FROM orders o
         JOIN customers c ON c.id = o.customer_id",
    )?;
    let ord_rows = ord_stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, i64>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, i64>(7)?,
            row.get::<_, Option<String>>(8)?,
            row.get::<_, String>(9)?,
            row.get::<_, Option<String>>(10)?,
        ))
    })?;

    for row in ord_rows {
        let (
            order_id,
            folio,
            customer_id,
            customer_name,
            customer_phone,
            customer_active,
            status_raw,
            total_cents,
            due_at,
            created_at,
            ready_at,
        ) = row?;

        let status = parse_order_status(&status_raw)?;
        let paid = paid_by_order.get(&order_id).copied().unwrap_or(0);
        let balance_cents = total_cents.saturating_sub(paid).max(0);

        // Open order receivables & due urgency
        if status == OrderStatus::Delivered && balance_cents > 0 {
            delivered_balance_cents = delivered_balance_cents.saturating_add(balance_cents);
        } else if matches!(status, OrderStatus::Received | OrderStatus::InProgress) {
            in_progress_balance_cents = in_progress_balance_cents.saturating_add(balance_cents);
            if let Some(due_iso) = &due_at
                && let Ok(due_dt) = DateTime::parse_from_rfc3339(due_iso)
            {
                let due_utc = due_dt.with_timezone(&Utc);
                let due_local_date = due_dt.with_timezone(tz).date_naive();
                let is_overdue = due_utc < now_utc;
                if is_overdue {
                    overdue_due_count += 1;
                } else if due_local_date == today_local {
                    due_today_count += 1;
                }
                if is_overdue || due_local_date <= today_local + Duration::days(2) {
                    urgent_candidates.push((
                        due_utc,
                        UrgentOrderRow {
                            order_id,
                            folio: folio.clone(),
                            customer_name: customer_name.clone(),
                            customer_phone: customer_phone.clone(),
                            status,
                            due_at: due_iso.clone(),
                            is_overdue,
                            balance_cents,
                        },
                    ));
                }
            }
        }

        let Ok(created_dt) = DateTime::parse_from_rfc3339(&created_at) else {
            continue;
        };
        let created_utc = created_dt.with_timezone(&Utc);
        let created_local = created_dt.with_timezone(tz);
        let local_date = created_local.date_naive();

        // Lifetime customer tracking for inactive win-back list
        let life = lifetime_customers
            .entry(customer_id)
            .or_insert_with(|| LifetimeCustomerAcc {
                customer_id,
                customer_name: customer_name.clone(),
                customer_phone: customer_phone.clone(),
                active: customer_active != 0,
                total_orders: 0,
                lifetime_billed_cents: 0,
                last_order_utc: created_utc,
                last_order_iso: created_at.clone(),
            });
        life.total_orders += 1;
        life.lifetime_billed_cents = life.lifetime_billed_cents.saturating_add(total_cents);
        if created_utc > life.last_order_utc {
            life.last_order_utc = created_utc;
            life.last_order_iso = created_at.clone();
        }

        if local_date >= from && local_date <= to {
            orders_in_range.insert(order_id);
            cur_orders_created += 1;
            cur_orders_billed = cur_orders_billed.saturating_add(total_cents);
            if let Some(day) = daily_map.get_mut(&local_date) {
                day.orders_created += 1;
            }

            // Demand by weekday (Mon=0..Sun=6) and time slot
            let wd_idx = usize::try_from(created_local.weekday().number_from_monday() - 1)
                .unwrap_or(0)
                .min(6);
            weekday_orders[wd_idx] += 1;
            weekday_billed[wd_idx] = weekday_billed[wd_idx].saturating_add(total_cents);

            let slot = slot_for_hour(created_local.hour());
            if let Some((cnt, billed)) = slot_orders.get_mut(&slot) {
                *cnt += 1;
                *billed = billed.saturating_add(total_cents);
            }

            // Top customer accumulator
            let cust = period_customers
                .entry(customer_id)
                .or_insert_with(|| PeriodCustomerAcc {
                    customer_id,
                    customer_name,
                    customer_phone,
                    order_count: 0,
                    total_billed_cents: 0,
                    pending_balance_cents: 0,
                });
            cust.order_count += 1;
            cust.total_billed_cents = cust.total_billed_cents.saturating_add(total_cents);
            cust.pending_balance_cents = cust.pending_balance_cents.saturating_add(balance_cents);

            // Turnaround time (created -> ready)
            if let Some(ready_iso) = &ready_at
                && let Ok(ready_dt) = DateTime::parse_from_rfc3339(ready_iso)
            {
                let mins = ready_dt
                    .with_timezone(&Utc)
                    .signed_duration_since(created_utc)
                    .num_minutes();
                if mins >= 0 {
                    turnaround_total_mins = turnaround_total_mins.saturating_add(mins);
                    turnaround_count += 1;
                }
            }
        } else if local_date >= prev_from && local_date <= prev_to {
            prev_orders_created += 1;
            prev_orders_billed = prev_orders_billed.saturating_add(total_cents);
        }
    }

    let cur_avg_ticket = if cur_orders_created > 0 {
        cur_orders_billed / cur_orders_created
    } else {
        0
    };
    let prev_avg_ticket = if prev_orders_created > 0 {
        prev_orders_billed / prev_orders_created
    } else {
        0
    };

    // 3. Top requested services from orders created in range
    struct ServiceAccumulator {
        service_id: i64,
        service_name: String,
        pricing_type: PricingType,
        order_ids: HashSet<i64>,
        line_count: i64,
        total_quantity_or_grams: i64,
        total_revenue_cents: i64,
    }

    let mut svc_map: HashMap<(i64, String, PricingType), ServiceAccumulator> = HashMap::new();
    if !orders_in_range.is_empty() {
        let mut item_stmt = conn.prepare(
            "SELECT order_id, service_id, service_name, pricing_type, quantity_or_grams, subtotal_cents
             FROM order_items",
        )?;
        let item_rows = item_stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })?;

        for row in item_rows {
            let (
                order_id,
                service_id,
                service_name,
                pricing_type_raw,
                quantity_or_grams,
                subtotal_cents,
            ) = row?;
            if !orders_in_range.contains(&order_id) {
                continue;
            }
            let pricing_type = PricingType::parse(&pricing_type_raw)?;
            let key = (service_id, service_name.clone(), pricing_type);
            let entry = svc_map.entry(key).or_insert_with(|| ServiceAccumulator {
                service_id,
                service_name,
                pricing_type,
                order_ids: HashSet::new(),
                line_count: 0,
                total_quantity_or_grams: 0,
                total_revenue_cents: 0,
            });
            entry.order_ids.insert(order_id);
            entry.line_count += 1;
            entry.total_quantity_or_grams = entry
                .total_quantity_or_grams
                .saturating_add(quantity_or_grams);
            entry.total_revenue_cents = entry.total_revenue_cents.saturating_add(subtotal_cents);
        }
    }

    let mut top_services: Vec<TopServiceRow> = svc_map
        .into_values()
        .map(|acc| TopServiceRow {
            service_id: acc.service_id,
            service_name: acc.service_name,
            pricing_type: acc.pricing_type,
            order_count: i64::try_from(acc.order_ids.len()).unwrap_or(i64::MAX),
            line_count: acc.line_count,
            total_quantity_or_grams: acc.total_quantity_or_grams,
            total_revenue_cents: acc.total_revenue_cents,
        })
        .collect();

    top_services.sort_by(|a, b| {
        b.total_revenue_cents
            .cmp(&a.total_revenue_cents)
            .then_with(|| b.order_count.cmp(&a.order_count))
            .then_with(|| a.service_name.cmp(&b.service_name))
    });

    // 4. Demand breakdown
    let by_weekday: Vec<WeekdayDemandRow> = (0..7)
        .map(|i| WeekdayDemandRow {
            weekday: u8::try_from(i + 1).unwrap_or(1),
            orders_count: weekday_orders[i],
            billed_cents: weekday_billed[i],
        })
        .collect();

    let (busiest_weekday, slowest_weekday) = if cur_orders_created > 0 {
        let busiest = by_weekday
            .iter()
            .max_by(|a, b| {
                a.orders_count
                    .cmp(&b.orders_count)
                    .then_with(|| a.billed_cents.cmp(&b.billed_cents))
            })
            .map(|row| row.weekday);
        let slowest = by_weekday
            .iter()
            .min_by(|a, b| {
                a.orders_count
                    .cmp(&b.orders_count)
                    .then_with(|| a.billed_cents.cmp(&b.billed_cents))
            })
            .map(|row| row.weekday);
        (busiest, slowest)
    } else {
        (None, None)
    };

    let by_time_slot = [TimeSlot::Morning, TimeSlot::Midday, TimeSlot::Afternoon]
        .into_iter()
        .map(|slot| {
            let (orders_count, billed_cents) = slot_orders.get(&slot).copied().unwrap_or((0, 0));
            TimeSlotDemandRow {
                slot,
                orders_count,
                billed_cents,
            }
        })
        .collect();

    // 5. Customer insights (top & inactive repeat customers)
    let mut top_customers: Vec<TopCustomerRow> = period_customers
        .into_values()
        .map(|c| TopCustomerRow {
            customer_id: c.customer_id,
            customer_name: c.customer_name,
            customer_phone: c.customer_phone,
            order_count: c.order_count,
            total_billed_cents: c.total_billed_cents,
            pending_balance_cents: c.pending_balance_cents,
        })
        .collect();
    top_customers.sort_by(|a, b| {
        b.total_billed_cents
            .cmp(&a.total_billed_cents)
            .then_with(|| b.order_count.cmp(&a.order_count))
            .then_with(|| a.customer_name.cmp(&b.customer_name))
    });
    top_customers.truncate(MAX_TOP_CUSTOMERS);

    let mut inactive_customers: Vec<InactiveCustomerRow> = lifetime_customers
        .into_values()
        .filter_map(|c| {
            if !c.active || c.total_orders < INACTIVE_CUSTOMER_MIN_ORDERS {
                return None;
            }
            let days = now_utc
                .signed_duration_since(c.last_order_utc)
                .num_days()
                .max(0);
            if days < INACTIVE_CUSTOMER_DAYS {
                return None;
            }
            Some(InactiveCustomerRow {
                customer_id: c.customer_id,
                customer_name: c.customer_name,
                customer_phone: c.customer_phone,
                total_orders: c.total_orders,
                lifetime_billed_cents: c.lifetime_billed_cents,
                last_order_at: c.last_order_iso,
                days_since_last_order: days,
            })
        })
        .collect();
    inactive_customers.sort_by(|a, b| {
        b.total_orders
            .cmp(&a.total_orders)
            .then_with(|| b.days_since_last_order.cmp(&a.days_since_last_order))
            .then_with(|| a.customer_name.cmp(&b.customer_name))
    });
    inactive_customers.truncate(MAX_INACTIVE_CUSTOMERS);

    // 6. Unclaimed (ready & stored) orders & operations health
    let inv = inventory::list_inventory_at(conn, None, now_utc)?;
    let stored_items: Vec<InventoryItem> = inv
        .items
        .into_iter()
        .filter(|item| item.disposition == StorageDisposition::Stored)
        .collect();
    let total_value_cents = stored_items
        .iter()
        .fold(0i64, |acc, item| acc.saturating_add(item.total_cents));
    let ready_balance_cents = stored_items
        .iter()
        .fold(0i64, |acc, item| acc.saturating_add(item.balance_cents));
    let oldest_items = stored_items
        .into_iter()
        .take(MAX_UNCLAIMED_PREVIEW)
        .collect();

    urgent_candidates.sort_by_key(|(due_utc, _)| *due_utc);
    let urgent_orders: Vec<UrgentOrderRow> = urgent_candidates
        .into_iter()
        .take(MAX_URGENT_ORDERS)
        .map(|(_, row)| row)
        .collect();

    let avg_turnaround_hours = if turnaround_count > 0 {
        // Half-up rounding to integer hours
        let avg_mins = turnaround_total_mins / turnaround_count;
        Some((avg_mins + 30) / 60)
    } else {
        None
    };

    Ok(ReportsSnapshot {
        from_date: from.format("%Y-%m-%d").to_string(),
        to_date: to.format("%Y-%m-%d").to_string(),
        previous_from_date: prev_from.format("%Y-%m-%d").to_string(),
        previous_to_date: prev_to.format("%Y-%m-%d").to_string(),
        summary: SalesSummary {
            total_collected_cents: cur_collected,
            cash_cents: cur_cash,
            card_cents: cur_card,
            transfer_cents: cur_transfer,
            payment_count: cur_pay_count,
            orders_created: cur_orders_created,
            orders_billed_cents: cur_orders_billed,
            average_ticket_cents: cur_avg_ticket,
        },
        previous_summary: SalesSummary {
            total_collected_cents: prev_collected,
            cash_cents: prev_cash,
            card_cents: prev_card,
            transfer_cents: prev_transfer,
            payment_count: prev_pay_count,
            orders_created: prev_orders_created,
            orders_billed_cents: prev_orders_billed,
            average_ticket_cents: prev_avg_ticket,
        },
        daily_sales: daily_map.into_values().collect(),
        top_services,
        demand: DemandBreakdown {
            by_weekday,
            by_time_slot,
            busiest_weekday,
            slowest_weekday,
        },
        customers: CustomerInsights {
            top_customers,
            inactive_customers,
        },
        operations: OperationsHealth {
            in_progress_balance_cents,
            ready_balance_cents,
            delivered_balance_cents,
            total_receivables_cents: in_progress_balance_cents
                .saturating_add(ready_balance_cents)
                .saturating_add(delivered_balance_cents),
            avg_turnaround_hours,
            overdue_due_count,
            due_today_count,
            urgent_orders,
        },
        unclaimed: UnclaimedSummary {
            threshold_days: inv.threshold_days,
            stored_count: inv.stored_count,
            warning_count: inv.warning_count,
            overdue_count: inv.overdue_count,
            total_value_cents,
            pending_balance_cents: ready_balance_cents,
            oldest_items,
        },
    })
}

#[cfg(test)]
mod tests {
    use chrono::FixedOffset;
    use rusqlite::params;

    use super::*;
    use crate::customers::{self, CustomerInput};
    use crate::db;
    use crate::orders::{self, CreateOrderInput, OrderItemInput, OrderStatus, PaymentInput};
    use crate::services::{self, ServiceInput};

    fn mexico_tz() -> FixedOffset {
        // UTC-6 (Mexico Central / Oaxaca)
        FixedOffset::west_opt(6 * 3600).unwrap()
    }

    #[test]
    fn computes_comparatives_demand_customers_and_operations_health() {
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
                opening_cents: 0,
                notes: String::new(),
            },
        )
        .unwrap();

        let maria = customers::create(
            &conn,
            &CustomerInput {
                name: "María López".into(),
                phone: "9512487599".into(),
                notes: String::new(),
            },
        )
        .unwrap();
        let luis = customers::create(
            &conn,
            &CustomerInput {
                name: "Luis Pérez".into(),
                phone: "9519998877".into(),
                notes: String::new(),
            },
        )
        .unwrap();

        let kg_svc = services::create(
            &conn,
            &ServiceInput {
                name: "Lavado por kilo".into(),
                pricing_type: PricingType::Kg,
                price_cents: 3000,
            },
        )
        .unwrap();

        let blanket_svc = services::create(
            &conn,
            &ServiceInput {
                name: "Cobertor".into(),
                pricing_type: PricingType::Piece,
                price_cents: 12000,
            },
        )
        .unwrap();

        // Previous period order (2026-06-13 10:00 local = 16:00Z) for comparative check
        let prev_order = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: maria.id,
                items: vec![OrderItemInput {
                    service_id: kg_svc.id,
                    quantity_or_grams: 2000, // 6000
                }],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 6000,
                }),
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE orders SET created_at = '2026-06-13T16:00:00.000Z' WHERE id = ?1",
            params![prev_order.summary.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE payments SET created_at = '2026-06-13T16:00:00.000Z' WHERE order_id = ?1",
            params![prev_order.summary.id],
        )
        .unwrap();

        // Inactive repeat customer: Luis had 2 orders > 40 days ago
        for ts in ["2026-04-01T16:00:00.000Z", "2026-05-01T16:00:00.000Z"] {
            let old = orders::create(
                &mut conn,
                user_id,
                &CreateOrderInput {
                    customer_id: luis.id,
                    items: vec![OrderItemInput {
                        service_id: kg_svc.id,
                        quantity_or_grams: 1000,
                    }],
                    due_at: None,
                    notes: String::new(),
                    initial_payment: Some(PaymentInput {
                        method: PaymentMethod::Cash,
                        amount_cents: 3000,
                    }),
                },
            )
            .unwrap();
            orders::update_status(&conn, old.summary.id, OrderStatus::InProgress, false).unwrap();
            orders::update_status(&conn, old.summary.id, OrderStatus::Ready, false).unwrap();
            orders::update_status(&conn, old.summary.id, OrderStatus::Delivered, false).unwrap();
            conn.execute(
                "UPDATE orders SET created_at = ?1 WHERE id = ?2",
                params![ts, old.summary.id],
            )
            .unwrap();
            conn.execute(
                "UPDATE payments SET created_at = ?1 WHERE order_id = ?2",
                params![ts, old.summary.id],
            )
            .unwrap();
        }

        // Order 1 (current period): Monday 2026-06-15 21:00 local (UTC-6) = 2026-06-16T03:00:00Z
        // Ready 24h later -> turnaround = 24h, unpaid balance = $110.00
        let o1 = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: maria.id,
                items: vec![
                    OrderItemInput {
                        service_id: kg_svc.id,
                        quantity_or_grams: 3000, // 9000
                    },
                    OrderItemInput {
                        service_id: blanket_svc.id,
                        quantity_or_grams: 1, // 12000
                    },
                ],
                due_at: None,
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Cash,
                    amount_cents: 10000,
                }),
            },
        )
        .unwrap();
        orders::update_status(&conn, o1.summary.id, OrderStatus::InProgress, false).unwrap();
        orders::update_status(&conn, o1.summary.id, OrderStatus::Ready, false).unwrap();
        conn.execute(
            "UPDATE orders
             SET created_at = '2026-06-16T03:00:00.000Z',
                 ready_at = '2026-06-17T03:00:00.000Z'
             WHERE id = ?1",
            params![o1.summary.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE payments SET created_at = '2026-06-16T03:00:00.000Z' WHERE order_id = ?1",
            params![o1.summary.id],
        )
        .unwrap();

        // Order 2 (current period): Tuesday 2026-06-16 10:00 local (16:00Z), in_progress, overdue due_at!
        let o2 = orders::create(
            &mut conn,
            user_id,
            &CreateOrderInput {
                customer_id: maria.id,
                items: vec![OrderItemInput {
                    service_id: kg_svc.id,
                    quantity_or_grams: 2000, // 6000
                }],
                due_at: Some("2026-06-16T17:00:00.000Z".into()),
                notes: String::new(),
                initial_payment: Some(PaymentInput {
                    method: PaymentMethod::Card,
                    amount_cents: 2000,
                }),
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE orders SET created_at = '2026-06-16T16:00:00.000Z' WHERE id = ?1",
            params![o2.summary.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE payments SET created_at = '2026-06-16T16:00:00.000Z' WHERE order_id = ?1",
            params![o2.summary.id],
        )
        .unwrap();

        let now = DateTime::parse_from_rfc3339("2026-06-16T18:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let report =
            build_reports_in_tz(&conn, "2026-06-15", "2026-06-17", &mexico_tz(), now).unwrap();

        // Period vs previous period (12..14)
        assert_eq!(report.previous_from_date, "2026-06-12");
        assert_eq!(report.previous_to_date, "2026-06-14");
        assert_eq!(report.summary.total_collected_cents, 12000);
        assert_eq!(report.previous_summary.total_collected_cents, 6000);

        // Demand peaks: 1 morning order (10:00 local) + 1 afternoon order (21:00 local)
        assert_eq!(report.demand.by_weekday.len(), 7);
        assert_eq!(report.demand.by_time_slot[0].orders_count, 1); // Morning
        assert_eq!(report.demand.by_time_slot[1].orders_count, 0); // Midday
        assert_eq!(report.demand.by_time_slot[2].orders_count, 1); // Afternoon
        assert_eq!(report.demand.busiest_weekday, Some(1)); // Mon had $210 > Tue $60

        // Top & inactive customers
        assert_eq!(report.customers.top_customers.len(), 1);
        assert_eq!(
            report.customers.top_customers[0].customer_name,
            "María López"
        );
        assert_eq!(report.customers.top_customers[0].total_billed_cents, 27000);

        assert_eq!(report.customers.inactive_customers.len(), 1);
        assert_eq!(
            report.customers.inactive_customers[0].customer_name,
            "Luis Pérez"
        );
        assert_eq!(report.customers.inactive_customers[0].total_orders, 2);
        assert!(report.customers.inactive_customers[0].days_since_last_order >= 45);

        // Operations health
        assert_eq!(report.operations.in_progress_balance_cents, 4000);
        assert_eq!(report.operations.ready_balance_cents, 11000);
        assert_eq!(report.operations.delivered_balance_cents, 0);
        assert_eq!(report.operations.total_receivables_cents, 15000);
        assert_eq!(report.operations.avg_turnaround_hours, Some(24));
        assert_eq!(report.operations.overdue_due_count, 1);
        assert_eq!(report.operations.urgent_orders.len(), 1);
        assert!(report.operations.urgent_orders[0].is_overdue);

        // Delivering o1 on credit moves its balance from ready to delivered receivables
        orders::update_status(&conn, o1.summary.id, OrderStatus::Delivered, true).unwrap();
        let after_credit =
            build_reports_in_tz(&conn, "2026-06-15", "2026-06-17", &mexico_tz(), now).unwrap();
        assert_eq!(after_credit.operations.ready_balance_cents, 0);
        assert_eq!(after_credit.operations.delivered_balance_cents, 11000);
        assert_eq!(after_credit.operations.total_receivables_cents, 15000);
    }

    #[test]
    fn rejects_invalid_or_oversized_date_ranges() {
        let conn = db::open_in_memory().unwrap();
        let now = Utc::now();
        assert!(matches!(
            build_reports_in_tz(&conn, "2026-06-20", "2026-06-15", &mexico_tz(), now),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            build_reports_in_tz(&conn, "2025-01-01", "2026-12-31", &mexico_tz(), now),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            build_reports_in_tz(&conn, "not-a-date", "2026-06-15", &mexico_tz(), now),
            Err(AppError::Validation(_))
        ));
    }
}
