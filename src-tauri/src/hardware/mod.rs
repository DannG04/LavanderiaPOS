//! Hardware abstractions (thermal printer, cash drawer, and serial scale).
//!
//! All device communication is hidden behind Rust traits so business logic
//! and UI stay independent of physical hardware models.

pub mod printer;
pub mod scale;
