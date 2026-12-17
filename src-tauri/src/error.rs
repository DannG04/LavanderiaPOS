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
    #[error("active customer with this name already exists")]
    DuplicateCustomerName,
    #[error("active customer with this phone already exists")]
    DuplicateCustomerPhone,
    #[error("order has pending balance")]
    UnpaidOrder,
    #[error("invalid order status transition")]
    InvalidTransition,
    #[error("payment exceeds pending balance")]
    PaymentExceedsBalance,
    #[error("order can only be modified while received or in progress")]
    OrderNotEditable,
    #[error("order total cannot be lower than already paid amount")]
    TotalBelowPaid,
    #[error("cash register is closed")]
    CashRegisterClosed,
    #[error("cash register is already open")]
    CashRegisterAlreadyOpen,
    #[error("initial setup already completed")]
    SetupAlreadyDone,
    #[error("hardware error: {0}")]
    Hardware(String),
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
            Self::DuplicateCustomerName => "duplicate_customer_name",
            Self::DuplicateCustomerPhone => "duplicate_customer_phone",
            Self::UnpaidOrder => "unpaid_order",
            Self::InvalidTransition => "invalid_transition",
            Self::PaymentExceedsBalance => "payment_exceeds_balance",
            Self::OrderNotEditable => "order_not_editable",
            Self::TotalBelowPaid => "total_below_paid",
            Self::CashRegisterClosed => "cash_register_closed",
            Self::CashRegisterAlreadyOpen => "cash_register_already_open",
            Self::SetupAlreadyDone => "setup_already_done",
            Self::Hardware(_) => "hardware",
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

    #[test]
    fn serializes_order_domain_error_kinds() {
        assert_eq!(
            serde_json::to_value(AppError::UnpaidOrder).unwrap()["kind"],
            "unpaid_order"
        );
        assert_eq!(
            serde_json::to_value(AppError::InvalidTransition).unwrap()["kind"],
            "invalid_transition"
        );
        assert_eq!(
            serde_json::to_value(AppError::PaymentExceedsBalance).unwrap()["kind"],
            "payment_exceeds_balance"
        );
        assert_eq!(
            serde_json::to_value(AppError::Hardware("printer offline".into())).unwrap()["kind"],
            "hardware"
        );
        assert_eq!(
            serde_json::to_value(AppError::CashRegisterClosed).unwrap()["kind"],
            "cash_register_closed"
        );
        assert_eq!(
            serde_json::to_value(AppError::CashRegisterAlreadyOpen).unwrap()["kind"],
            "cash_register_already_open"
        );
        assert_eq!(
            serde_json::to_value(AppError::DuplicateCustomerName).unwrap()["kind"],
            "duplicate_customer_name"
        );
        assert_eq!(
            serde_json::to_value(AppError::DuplicateCustomerPhone).unwrap()["kind"],
            "duplicate_customer_phone"
        );
        assert_eq!(
            serde_json::to_value(AppError::OrderNotEditable).unwrap()["kind"],
            "order_not_editable"
        );
        assert_eq!(
            serde_json::to_value(AppError::TotalBelowPaid).unwrap()["kind"],
            "total_below_paid"
        );
    }
}
