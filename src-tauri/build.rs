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
];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS));
    if let Err(err) = tauri_build::try_build(attributes) {
        panic!("tauri build script failed: {err:#}");
    }
}
