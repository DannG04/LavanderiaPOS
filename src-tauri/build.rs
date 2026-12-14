/// App commands exposed to the frontend. Each one must also be granted in
/// `capabilities/default.json` as `allow-<command-name-kebab>`.
const APP_COMMANDS: &[&str] = &[
    "get_auth_status",
    "create_initial_admin",
    "list_login_users",
    "login",
    "logout",
    "list_customers",
    "create_customer",
    "update_customer",
    "set_customer_active",
    "list_services",
    "create_service",
    "update_service",
    "set_service_active",
    "list_orders",
    "get_order",
    "create_order",
    "update_order_status",
    "add_order_payment",
    "get_printer_config",
    "update_printer_config",
    "list_system_printers",
    "print_order_ticket",
    "reprint_order_ticket_by_folio",
    "print_test_ticket",
    "open_cash_drawer",
    "get_scale_config",
    "update_scale_config",
    "list_serial_ports",
    "read_scale_weight",
    "get_backup_status",
    "update_backup_config",
    "create_backup_now",
    "list_inventory",
    "update_order_storage",
    "dispose_unclaimed_order",
    "restore_unclaimed_order",
    "update_unclaimed_threshold",
    "get_reports",
    "print_sales_report",
    "get_cash_register_state",
    "open_cash_register",
    "record_cash_movement",
    "close_cash_register",
    "list_cash_closings",
    "get_cash_closing",
    "print_cash_closing",
];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS));
    if let Err(err) = tauri_build::try_build(attributes) {
        panic!("tauri build script failed: {err:#}");
    }
}
