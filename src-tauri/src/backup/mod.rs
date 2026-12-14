//! Automatic daily SQLite backup using atomic `VACUUM INTO`.
//!
//! Creates self-contained single-file `.db` snapshots safe to copy even while
//! the live database operates in WAL mode, prunes old backups by retention
//! count, and optionally mirrors each snapshot to a secondary folder (e.g.,
//! USB drive or cloud-synced directory).

use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use chrono::{DateTime, Local, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const MIN_RETENTION_COUNT: u32 = 3;
pub const MAX_RETENTION_COUNT: u32 = 365;
pub const DEFAULT_RETENTION_COUNT: u32 = 30;
pub const SECONDARY_DIR_MAX_LEN: usize = 260;

const BACKUP_FILE_PREFIX: &str = "lavanderia-backup-";
const BACKUP_FILE_EXT: &str = ".db";

const KEY_BACKUP_ENABLED: &str = "backup_enabled";
const KEY_BACKUP_RETENTION_COUNT: &str = "backup_retention_count";
const KEY_BACKUP_SECONDARY_DIR: &str = "backup_secondary_dir";
const KEY_BACKUP_LAST_AT: &str = "backup_last_at";
const KEY_BACKUP_LAST_DATE: &str = "backup_last_date";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupConfig {
    pub enabled: bool,
    pub retention_count: u32,
    pub secondary_dir: String,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            retention_count: DEFAULT_RETENTION_COUNT,
            secondary_dir: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub config: BackupConfig,
    pub primary_dir: String,
    pub last_backup_at: Option<String>,
    pub last_backup_date: Option<String>,
    pub backups: Vec<BackupFileInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRunResult {
    pub backup: BackupFileInfo,
    pub secondary_copied: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secondary_error: Option<String>,
    pub pruned_count: usize,
}

fn load_settings_map(conn: &Connection) -> AppResult<HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings WHERE key LIKE 'backup_%'")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut map = HashMap::new();
    for row in rows {
        let (key, value) = row?;
        map.insert(key, value);
    }
    Ok(map)
}

pub fn load_config(conn: &Connection) -> AppResult<BackupConfig> {
    let mut map = load_settings_map(conn)?;
    let defaults = BackupConfig::default();

    let enabled = map
        .get(KEY_BACKUP_ENABLED)
        .map(|v| v != "false")
        .unwrap_or(defaults.enabled);
    let retention_count = map
        .get(KEY_BACKUP_RETENTION_COUNT)
        .and_then(|v| v.parse::<u32>().ok())
        .filter(|&n| (MIN_RETENTION_COUNT..=MAX_RETENTION_COUNT).contains(&n))
        .unwrap_or(defaults.retention_count);
    let secondary_dir = map.remove(KEY_BACKUP_SECONDARY_DIR).unwrap_or_default();

    Ok(BackupConfig {
        enabled,
        retention_count,
        secondary_dir,
    })
}

fn validate_config(input: &BackupConfig) -> AppResult<BackupConfig> {
    if !(MIN_RETENTION_COUNT..=MAX_RETENTION_COUNT).contains(&input.retention_count) {
        return Err(AppError::Validation(
            "la retención debe estar entre 3 y 365 respaldos",
        ));
    }

    let trimmed = input.secondary_dir.trim();
    if trimmed.chars().count() > SECONDARY_DIR_MAX_LEN {
        return Err(AppError::Validation(
            "la ruta de respaldo secundario es demasiado larga",
        ));
    }

    if !trimmed.is_empty() {
        let path = Path::new(trimmed);
        if !path.is_absolute() {
            return Err(AppError::Validation(
                "la carpeta secundaria debe ser una ruta absoluta (ej. D:\\Respaldos\\Lavanderia)",
            ));
        }
        if path
            .components()
            .any(|component| matches!(component, Component::ParentDir))
        {
            return Err(AppError::Validation(
                "la ruta de respaldo secundario no puede contener '..'",
            ));
        }
        fs::create_dir_all(path).map_err(|_| {
            AppError::Validation("no se pudo acceder o crear la carpeta de respaldo secundario")
        })?;
    }

    Ok(BackupConfig {
        enabled: input.enabled,
        retention_count: input.retention_count,
        secondary_dir: trimmed.to_owned(),
    })
}

pub fn save_config(conn: &mut Connection, input: &BackupConfig) -> AppResult<BackupConfig> {
    let clean = validate_config(input)?;
    let enabled_str = if clean.enabled { "true" } else { "false" };
    let retention_str = clean.retention_count.to_string();

    let pairs: &[(&str, &str)] = &[
        (KEY_BACKUP_ENABLED, enabled_str),
        (KEY_BACKUP_RETENTION_COUNT, &retention_str),
        (KEY_BACKUP_SECONDARY_DIR, &clean.secondary_dir),
    ];

    upsert_settings(conn, pairs)?;
    Ok(clean)
}

fn upsert_settings(conn: &mut Connection, pairs: &[(&str, &str)]) -> AppResult<()> {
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
    Ok(())
}

fn unique_backup_path(dir: &Path, now_local: DateTime<Local>) -> PathBuf {
    let stem = format!(
        "{BACKUP_FILE_PREFIX}{}",
        now_local.format("%Y-%m-%d_%H%M%S")
    );
    let direct = dir.join(format!("{stem}{BACKUP_FILE_EXT}"));
    if !direct.exists() {
        return direct;
    }
    for suffix in 1u32..=999 {
        let candidate = dir.join(format!("{stem}_{suffix}{BACKUP_FILE_EXT}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!(
        "{stem}_{}{BACKUP_FILE_EXT}",
        now_local.timestamp_subsec_millis()
    ))
}

fn is_backup_file_name(name: &str) -> bool {
    name.starts_with(BACKUP_FILE_PREFIX) && name.ends_with(BACKUP_FILE_EXT)
}

fn list_backups_in_dir(dir: &Path) -> AppResult<Vec<BackupFileInfo>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(dir).map_err(|err| {
        AppError::Internal(format!("no se pudo leer carpeta de respaldos: {err}"))
    })?;

    let mut files = Vec::new();
    for entry in entries {
        let Ok(entry) = entry else { continue };
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !is_backup_file_name(file_name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let created_at = meta
            .modified()
            .ok()
            .map(|t| {
                DateTime::<Utc>::from(t)
                    .format("%Y-%m-%dT%H:%M:%SZ")
                    .to_string()
            })
            .unwrap_or_default();

        files.push(BackupFileInfo {
            file_name: file_name.to_owned(),
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            created_at,
        });
    }

    // Filenames embed YYYY-MM-DD_HHMMSS, so descending lexicographic order = newest first.
    files.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    Ok(files)
}

fn prune_directory(dir: &Path, keep: usize) -> usize {
    let Ok(files) = list_backups_in_dir(dir) else {
        return 0;
    };
    let mut removed = 0usize;
    for old in files.into_iter().skip(keep) {
        if fs::remove_file(&old.path).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Executes an atomic `VACUUM INTO` snapshot, mirrors it to the optional
/// secondary directory, prunes excess snapshots, and updates last-run metadata.
pub fn create_backup(conn: &mut Connection, primary_dir: &Path) -> AppResult<BackupRunResult> {
    fs::create_dir_all(primary_dir).map_err(|err| {
        AppError::Internal(format!("no se pudo crear la carpeta de respaldos: {err}"))
    })?;

    let config = load_config(conn)?;
    let now_local = Local::now();
    let now_utc = Utc::now();
    let dest_path = unique_backup_path(primary_dir, now_local);
    let dest_str = dest_path.to_str().ok_or_else(|| {
        AppError::Internal("la ruta de respaldo contiene caracteres no válidos".into())
    })?;

    conn.execute("VACUUM INTO ?1", params![dest_str])?;

    let meta = fs::metadata(&dest_path).map_err(|err| {
        AppError::Internal(format!(
            "no se pudo verificar el archivo de respaldo: {err}"
        ))
    })?;
    let file_name = dest_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("lavanderia-backup.db")
        .to_owned();
    let created_at = now_utc.format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let today_local = now_local.format("%Y-%m-%d").to_string();

    upsert_settings(
        conn,
        &[
            (KEY_BACKUP_LAST_AT, &created_at),
            (KEY_BACKUP_LAST_DATE, &today_local),
        ],
    )?;

    let keep = usize::try_from(config.retention_count).unwrap_or(DEFAULT_RETENTION_COUNT as usize);
    let pruned_count = prune_directory(primary_dir, keep);

    let (secondary_copied, secondary_error) = if config.secondary_dir.is_empty() {
        (false, None)
    } else {
        let sec_dir = Path::new(&config.secondary_dir);
        match fs::create_dir_all(sec_dir)
            .and_then(|()| fs::copy(&dest_path, sec_dir.join(&file_name)))
        {
            Ok(_) => {
                let _ = prune_directory(sec_dir, keep);
                (true, None)
            }
            Err(err) => (
                false,
                Some(format!(
                    "el respaldo local se guardó, pero no se pudo copiar a la carpeta secundaria: {err}"
                )),
            ),
        }
    };

    Ok(BackupRunResult {
        backup: BackupFileInfo {
            file_name,
            path: dest_path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            created_at,
        },
        secondary_copied,
        secondary_error,
        pruned_count,
    })
}

/// Runs an automatic daily backup if enabled and no backup has been created
/// yet on the current local calendar day.
pub fn run_daily_backup_if_due(
    conn: &mut Connection,
    primary_dir: &Path,
) -> AppResult<Option<BackupRunResult>> {
    let config = load_config(conn)?;
    if !config.enabled {
        return Ok(None);
    }

    let map = load_settings_map(conn)?;
    let today_local = Local::now().format("%Y-%m-%d").to_string();
    if map.get(KEY_BACKUP_LAST_DATE).map(String::as_str) == Some(today_local.as_str()) {
        return Ok(None);
    }

    create_backup(conn, primary_dir).map(Some)
}

pub fn get_status(conn: &Connection, primary_dir: &Path) -> AppResult<BackupStatus> {
    let config = load_config(conn)?;
    let mut map = load_settings_map(conn)?;
    let backups = list_backups_in_dir(primary_dir)?;

    Ok(BackupStatus {
        config,
        primary_dir: primary_dir.to_string_lossy().into_owned(),
        last_backup_at: map.remove(KEY_BACKUP_LAST_AT).filter(|v| !v.is_empty()),
        last_backup_date: map.remove(KEY_BACKUP_LAST_DATE).filter(|v| !v.is_empty()),
        backups,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    struct TestDir(PathBuf);

    impl TestDir {
        fn new(label: &str) -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(1);
            let id = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "lavanderia-pos-backup-test-{}-{}-{id}",
                std::process::id(),
                label
            ));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn loads_defaults_and_validates_backup_config() {
        let mut conn = db::open_in_memory().unwrap();
        assert_eq!(load_config(&conn).unwrap(), BackupConfig::default());

        let bad_retention = BackupConfig {
            retention_count: 1,
            ..BackupConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &bad_retention),
            Err(AppError::Validation(_))
        ));

        let relative_path = BackupConfig {
            secondary_dir: "relative/backups".into(),
            ..BackupConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &relative_path),
            Err(AppError::Validation(_))
        ));

        let traversal_path = BackupConfig {
            secondary_dir: std::env::temp_dir()
                .join("a")
                .join("..")
                .join("b")
                .to_string_lossy()
                .into_owned(),
            ..BackupConfig::default()
        };
        assert!(matches!(
            save_config(&mut conn, &traversal_path),
            Err(AppError::Validation(_))
        ));

        let valid_dir = TestDir::new("valid-secondary");
        let valid = BackupConfig {
            enabled: true,
            retention_count: 14,
            secondary_dir: valid_dir.path().to_string_lossy().into_owned(),
        };
        let saved = save_config(&mut conn, &valid).unwrap();
        assert_eq!(saved, valid);
        assert_eq!(load_config(&conn).unwrap(), valid);
    }

    #[test]
    fn creates_valid_sqlite_snapshot_copies_to_secondary_and_prunes_old_files() {
        let primary = TestDir::new("primary");
        let secondary = TestDir::new("secondary");
        let mut conn = db::open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO customers (name) VALUES ('Cliente Respaldo')",
            [],
        )
        .unwrap();

        save_config(
            &mut conn,
            &BackupConfig {
                enabled: true,
                retention_count: 3,
                secondary_dir: secondary.path().to_string_lossy().into_owned(),
            },
        )
        .unwrap();

        // Seed 3 older fake backups so creating a 4th prunes the oldest 1.
        for name in [
            "lavanderia-backup-2026-01-01_080000.db",
            "lavanderia-backup-2026-01-02_080000.db",
            "lavanderia-backup-2026-01-03_080000.db",
        ] {
            std::fs::write(primary.path().join(name), b"old").unwrap();
        }

        let result = create_backup(&mut conn, primary.path()).unwrap();
        assert!(result.backup.size_bytes > 0);
        assert!(result.secondary_copied);
        assert!(result.secondary_error.is_none());
        assert_eq!(result.pruned_count, 1);

        // Verify the snapshot is a real, readable SQLite DB containing the inserted row.
        let restored = Connection::open(&result.backup.path).unwrap();
        let count: i64 = restored
            .query_row(
                "SELECT COUNT(*) FROM customers WHERE name = 'Cliente Respaldo'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);

        // Verify secondary copy exists too.
        assert!(secondary.path().join(&result.backup.file_name).exists());

        // Verify status lists 3 retained backups newest-first.
        let status = get_status(&conn, primary.path()).unwrap();
        assert_eq!(status.backups.len(), 3);
        assert!(status.last_backup_at.is_some());
        assert!(status.last_backup_date.is_some());
    }

    #[test]
    fn daily_backup_runs_once_per_local_day_and_respects_disabled_flag() {
        let primary = TestDir::new("daily");
        let mut conn = db::open_in_memory().unwrap();

        let first = run_daily_backup_if_due(&mut conn, primary.path()).unwrap();
        assert!(first.is_some());

        let second = run_daily_backup_if_due(&mut conn, primary.path()).unwrap();
        assert!(second.is_none());

        // Disabled skips even when no backup date is recorded.
        let mut conn2 = db::open_in_memory().unwrap();
        save_config(
            &mut conn2,
            &BackupConfig {
                enabled: false,
                retention_count: 10,
                secondary_dir: String::new(),
            },
        )
        .unwrap();
        assert!(
            run_daily_backup_if_due(&mut conn2, primary.path())
                .unwrap()
                .is_none()
        );
    }
}
