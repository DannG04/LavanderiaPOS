use tauri::State;

use crate::backup::{self, BackupConfig, BackupRunResult, BackupStatus};
use crate::error::AppResult;
use crate::state::AppState;

#[tauri::command]
pub fn get_backup_status(state: State<'_, AppState>) -> AppResult<BackupStatus> {
    state.require_user()?;
    backup::get_status(&*state.db()?, state.backups_dir())
}

#[tauri::command]
pub fn update_backup_config(
    state: State<'_, AppState>,
    input: BackupConfig,
) -> AppResult<BackupConfig> {
    state.require_admin()?;
    backup::save_config(&mut *state.db()?, &input)
}

#[tauri::command]
pub fn create_backup_now(state: State<'_, AppState>) -> AppResult<BackupRunResult> {
    state.require_admin()?;
    backup::create_backup(&mut *state.db()?, state.backups_dir())
}
