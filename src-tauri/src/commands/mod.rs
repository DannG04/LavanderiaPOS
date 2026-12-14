//! Thin `#[tauri::command]` wrappers. Business logic lives in domain modules.

pub mod auth;
pub mod backup;
pub mod cash;
pub mod customers;
pub mod hardware;
pub mod inventory;
pub mod orders;
pub mod reports;
pub mod services;
