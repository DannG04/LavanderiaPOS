#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

mod auth;
mod backup;
mod cash;
mod commands;
mod customers;
mod db;
mod error;
mod hardware;
mod inventory;
mod orders;
mod reports;
mod services;
mod state;

use tauri::Manager;

use crate::state::AppState;

const DB_FILE_NAME: &str = "lavanderia.db";
const BACKUPS_DIR_NAME: &str = "backups";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let mut conn = db::open(&data_dir.join(DB_FILE_NAME))?;
            let backups_dir = data_dir.join(BACKUPS_DIR_NAME);
            if let Err(err) = backup::run_daily_backup_if_due(&mut conn, &backups_dir) {
                eprintln!("warning: automatic daily backup skipped: {err}");
            }
            app.manage(AppState::with_backups_dir(conn, backups_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::auth::get_auth_status,
            commands::auth::create_initial_admin,
            commands::auth::list_login_users,
            commands::auth::login,
            commands::auth::logout,
            commands::customers::list_customers,
            commands::customers::create_customer,
            commands::customers::update_customer,
            commands::customers::set_customer_active,
            commands::services::list_services,
            commands::services::create_service,
            commands::services::update_service,
            commands::services::set_service_active,
            commands::orders::list_orders,
            commands::orders::get_order,
            commands::orders::create_order,
            commands::orders::update_order,
            commands::orders::update_order_status,
            commands::orders::add_order_payment,
            commands::hardware::get_printer_config,
            commands::hardware::update_printer_config,
            commands::hardware::list_system_printers,
            commands::hardware::print_order_ticket,
            commands::hardware::reprint_order_ticket_by_folio,
            commands::hardware::print_test_ticket,
            commands::hardware::open_cash_drawer,
            commands::hardware::get_scale_config,
            commands::hardware::update_scale_config,
            commands::hardware::list_serial_ports,
            commands::hardware::read_scale_weight,
            commands::backup::get_backup_status,
            commands::backup::update_backup_config,
            commands::backup::create_backup_now,
            commands::inventory::list_inventory,
            commands::inventory::update_order_storage,
            commands::inventory::dispose_unclaimed_order,
            commands::inventory::restore_unclaimed_order,
            commands::inventory::update_unclaimed_threshold,
            commands::reports::get_reports,
            commands::reports::print_sales_report,
            commands::cash::get_cash_register_state,
            commands::cash::open_cash_register,
            commands::cash::record_cash_movement,
            commands::cash::close_cash_register,
            commands::cash::list_cash_closings,
            commands::cash::get_cash_closing,
            commands::cash::print_cash_closing,
        ])
        .run(tauri::generate_context!());

    if let Err(err) = result {
        eprintln!("error while running Lavandería POS: {err}");
        std::process::exit(1);
    }
}
