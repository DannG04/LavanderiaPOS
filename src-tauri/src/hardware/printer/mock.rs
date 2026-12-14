//! In-memory mock printer for development without physical hardware and tests.

use std::sync::Mutex;

use crate::error::{AppError, AppResult};

use super::Printer;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MockPrintJob {
    pub doc_name: String,
    pub bytes: Vec<u8>,
}

/// Captures raw ESC/POS jobs in memory instead of talking to a physical device.
#[derive(Debug, Default)]
pub struct MockPrinter {
    jobs: Mutex<Vec<MockPrintJob>>,
}

impl MockPrinter {
    pub fn new() -> Self {
        Self::default()
    }

    #[cfg(test)]
    pub fn jobs(&self) -> Vec<MockPrintJob> {
        self.jobs.lock().unwrap().clone()
    }
}

impl Printer for MockPrinter {
    fn write_raw(&self, doc_name: &str, data: &[u8]) -> AppResult<()> {
        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| AppError::Internal("mock printer lock poisoned".into()))?;
        // Keep bounded history in memory during long POS shifts.
        const MAX_RECORDED_JOBS: usize = 50;
        if guard.len() >= MAX_RECORDED_JOBS {
            guard.remove(0);
        }
        guard.push(MockPrintJob {
            doc_name: doc_name.to_owned(),
            bytes: data.to_vec(),
        });
        Ok(())
    }
}
