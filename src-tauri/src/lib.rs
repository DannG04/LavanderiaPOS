#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

mod auth;
mod commands;
mod customers;
mod db;
mod error;
mod services;
mod state;

use tauri::Manager;

use crate::state::AppState;

const DB_FILE_NAME: &str = "lavanderia.db";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join(DB_FILE_NAME))?;
            app.manage(AppState::new(conn));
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
        ])
        .run(tauri::generate_context!());

    if let Err(err) = result {
        eprintln!("error while running Lavandería POS: {err}");
        std::process::exit(1);
    }
}
