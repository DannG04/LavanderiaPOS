use serde::{Serialize, Serializer};

/// Application error returned by every Tauri command.
///
/// Serialized over IPC as `{ kind, message, retryAfterSecs? }` so the frontend
/// can map `kind` to a localized message without parsing strings.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("validation error: {0}")]
    Validation(&'static str),
    #[error("invalid credentials")]
    InvalidCredentials,
    #[error("too many failed attempts, retry in {0} seconds")]
    LockedOut(u64),
    #[error("not authenticated")]
    Unauthenticated,
    #[error("forbidden")]
    Forbidden,
    #[error("not found")]
    NotFound,
    #[error("conflict: {0}")]
    Conflict(&'static str),
    #[error("initial setup already completed")]
    SetupAlreadyDone,
    #[error("internal error: {0}")]
    Internal(String),
}

impl AppError {
    fn kind(&self) -> &'static str {
        match self {
            Self::Database(_) => "database",
            Self::Io(_) => "io",
            Self::Validation(_) => "validation",
            Self::InvalidCredentials => "invalid_credentials",
            Self::LockedOut(_) => "locked_out",
            Self::Unauthenticated => "unauthenticated",
            Self::Forbidden => "forbidden",
            Self::NotFound => "not_found",
            Self::Conflict(_) => "conflict",
            Self::SetupAlreadyDone => "setup_already_done",
            Self::Internal(_) => "internal",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorPayload {
    kind: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    retry_after_secs: Option<u64>,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let retry_after_secs = match self {
            Self::LockedOut(secs) => Some(*secs),
            _ => None,
        };
        ErrorPayload {
            kind: self.kind(),
            message: self.to_string(),
            retry_after_secs,
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_kind_and_retry_after() {
        let json = serde_json::to_value(AppError::LockedOut(30)).unwrap();
        assert_eq!(json["kind"], "locked_out");
        assert_eq!(json["retryAfterSecs"], 30);
    }

    #[test]
    fn omits_retry_after_for_other_errors() {
        let json = serde_json::to_value(AppError::InvalidCredentials).unwrap();
        assert_eq!(json["kind"], "invalid_credentials");
        assert!(json.get("retryAfterSecs").is_none());
    }
}
