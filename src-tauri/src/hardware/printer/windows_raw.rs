//! Windows Print Spooler (`winspool.drv`) RAW printer driver.
//!
//! On Windows, sends raw ESC/POS byte streams directly through the installed
//! printer queue with datatype `"RAW"`. On non-Windows platforms, returns a
//! clean `AppError::Hardware` error so CI and cross-platform builds succeed.

use crate::error::AppResult;

use super::Printer;

#[derive(Debug, Clone)]
pub struct WindowsRawPrinter {
    printer_name: String,
}

impl WindowsRawPrinter {
    pub fn new(printer_name: String) -> Self {
        Self { printer_name }
    }
}

impl Printer for WindowsRawPrinter {
    fn write_raw(&self, doc_name: &str, data: &[u8]) -> AppResult<()> {
        platform::send_raw(&self.printer_name, doc_name, data)
    }
}

/// Lists local and connected printer names registered in the OS print spooler.
pub fn list_installed_printers() -> AppResult<Vec<String>> {
    platform::list_printers()
}

#[cfg(windows)]
#[allow(unsafe_code)]
mod platform {
    use std::ffi::{OsStr, c_void};
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    use crate::error::{AppError, AppResult};

    const PRINTER_ENUM_LOCAL: u32 = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x0000_0004;
    const ERROR_INSUFFICIENT_BUFFER: i32 = 122;

    #[repr(C)]
    struct DocInfo1W {
        doc_name: *mut u16,
        output_file: *mut u16,
        datatype: *mut u16,
    }

    #[repr(C)]
    struct PrinterInfo4W {
        printer_name: *mut u16,
        server_name: *mut u16,
        attributes: u32,
    }

    #[link(name = "winspool")]
    unsafe extern "system" {
        fn OpenPrinterW(
            printer_name: *const u16,
            printer_handle: *mut *mut c_void,
            defaults: *const c_void,
        ) -> i32;
        fn StartDocPrinterW(
            printer_handle: *mut c_void,
            level: u32,
            doc_info: *const DocInfo1W,
        ) -> u32;
        fn StartPagePrinter(printer_handle: *mut c_void) -> i32;
        fn WritePrinter(
            printer_handle: *mut c_void,
            buf: *const c_void,
            buf_len: u32,
            written: *mut u32,
        ) -> i32;
        fn EndPagePrinter(printer_handle: *mut c_void) -> i32;
        fn EndDocPrinter(printer_handle: *mut c_void) -> i32;
        fn ClosePrinter(printer_handle: *mut c_void) -> i32;
        fn EnumPrintersW(
            flags: u32,
            name: *const u16,
            level: u32,
            printer_enum: *mut u8,
            buf_len: u32,
            needed: *mut u32,
            returned: *mut u32,
        ) -> i32;
    }

    struct PrinterHandle(*mut c_void);

    impl Drop for PrinterHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: `self.0` is an open handle returned by `OpenPrinterW`.
                unsafe {
                    let _ = ClosePrinter(self.0);
                }
            }
        }
    }

    struct DocGuard(*mut c_void);

    impl Drop for DocGuard {
        fn drop(&mut self) {
            // SAFETY: `self.0` is valid for the lifetime of `PrinterHandle` and has an active doc.
            unsafe {
                let _ = EndDocPrinter(self.0);
            }
        }
    }

    struct PageGuard(*mut c_void);

    impl Drop for PageGuard {
        fn drop(&mut self) {
            // SAFETY: `self.0` is valid for the lifetime of `PrinterHandle` and has an active page.
            unsafe {
                let _ = EndPagePrinter(self.0);
            }
        }
    }

    fn to_wide_null(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(Some(0)).collect()
    }

    /// Reads a null-terminated UTF-16 string pointer returned by Win32.
    ///
    /// # Safety
    /// `ptr` must be null or point to a valid null-terminated UTF-16 buffer.
    unsafe fn wide_ptr_to_string(ptr: *const u16) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        let mut len = 0usize;
        // SAFETY: Caller guarantees `ptr` is null-terminated within an allocated Win32 buffer.
        while unsafe { *ptr.add(len) } != 0 {
            len += 1;
        }
        // SAFETY: `len` stops before the terminating NUL within the same allocation.
        let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
        Some(String::from_utf16_lossy(slice))
    }

    pub fn send_raw(printer_name: &str, doc_name: &str, data: &[u8]) -> AppResult<()> {
        let wide_printer = to_wide_null(printer_name);
        let mut raw_handle: *mut c_void = ptr::null_mut();

        // SAFETY: `wide_printer` is null-terminated UTF-16; `raw_handle` is a valid out-pointer.
        let opened = unsafe { OpenPrinterW(wide_printer.as_ptr(), &mut raw_handle, ptr::null()) };
        if opened == 0 || raw_handle.is_null() {
            return Err(AppError::Hardware(format!(
                "cannot open Windows printer '{printer_name}': {}",
                io::Error::last_os_error()
            )));
        }
        let handle = PrinterHandle(raw_handle);

        let mut wide_doc = to_wide_null(doc_name);
        let mut wide_datatype = to_wide_null("RAW");
        let doc_info = DocInfo1W {
            doc_name: wide_doc.as_mut_ptr(),
            output_file: ptr::null_mut(),
            datatype: wide_datatype.as_mut_ptr(),
        };

        // SAFETY: `handle.0` is an open printer handle and `doc_info` points to live UTF-16 buffers.
        let job_id = unsafe { StartDocPrinterW(handle.0, 1, &doc_info) };
        if job_id == 0 {
            return Err(AppError::Hardware(format!(
                "StartDocPrinterW failed for '{printer_name}': {}",
                io::Error::last_os_error()
            )));
        }
        let _doc_guard = DocGuard(handle.0);

        // SAFETY: `handle.0` has an active print job started by `StartDocPrinterW`.
        if unsafe { StartPagePrinter(handle.0) } == 0 {
            return Err(AppError::Hardware(format!(
                "StartPagePrinter failed for '{printer_name}': {}",
                io::Error::last_os_error()
            )));
        }
        let _page_guard = PageGuard(handle.0);

        let mut offset = 0usize;
        while offset < data.len() {
            let remaining = &data[offset..];
            let chunk_len = u32::try_from(remaining.len()).unwrap_or(u32::MAX);
            let mut written: u32 = 0;

            // SAFETY: `remaining` has at least `chunk_len` readable bytes and `written` is valid.
            let ok = unsafe {
                WritePrinter(
                    handle.0,
                    remaining.as_ptr().cast::<c_void>(),
                    chunk_len,
                    &mut written,
                )
            };
            if ok == 0 || written == 0 {
                return Err(AppError::Hardware(format!(
                    "WritePrinter failed for '{printer_name}': {}",
                    io::Error::last_os_error()
                )));
            }
            offset += written as usize;
        }

        Ok(())
    }

    pub fn list_printers() -> AppResult<Vec<String>> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut needed: u32 = 0;
        let mut returned: u32 = 0;

        // SAFETY: First call queries required buffer size with a null buffer and 0 length.
        let first_ok = unsafe {
            EnumPrintersW(
                flags,
                ptr::null(),
                4,
                ptr::null_mut(),
                0,
                &mut needed,
                &mut returned,
            )
        };
        if first_ok != 0 || needed == 0 {
            return Ok(Vec::new());
        }
        let last_err = io::Error::last_os_error();
        if last_err.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER) {
            return Err(AppError::Hardware(format!(
                "EnumPrintersW failed: {last_err}"
            )));
        }

        // Allocate an 8-byte aligned buffer large enough for `needed` bytes.
        let word_count = (needed as usize).div_ceil(std::mem::size_of::<u64>());
        let mut buffer = vec![0u64; word_count];
        let buf_bytes = u32::try_from(buffer.len() * std::mem::size_of::<u64>())
            .map_err(|_| AppError::Internal("printer buffer size overflow".into()))?;

        // SAFETY: `buffer` has `buf_bytes` writable bytes; pointers remain valid during the call.
        let ok = unsafe {
            EnumPrintersW(
                flags,
                ptr::null(),
                4,
                buffer.as_mut_ptr().cast::<u8>(),
                buf_bytes,
                &mut needed,
                &mut returned,
            )
        };
        if ok == 0 {
            return Err(AppError::Hardware(format!(
                "EnumPrintersW failed: {}",
                io::Error::last_os_error()
            )));
        }

        let count = returned as usize;
        let base = buffer.as_ptr().cast::<PrinterInfo4W>();
        let mut names = Vec::with_capacity(count);
        for index in 0..count {
            // SAFETY: Win32 wrote `returned` `PRINTER_INFO_4W` structs into `buffer`.
            let info = unsafe { ptr::read_unaligned(base.add(index)) };
            // SAFETY: `pPrinterName` points into the same `buffer` owned by this function.
            if let Some(name) = unsafe { wide_ptr_to_string(info.printer_name) }
                && !name.trim().is_empty()
            {
                names.push(name);
            }
        }
        names.sort_by_key(|name| name.to_lowercase());
        names.dedup();
        Ok(names)
    }
}

#[cfg(not(windows))]
mod platform {
    use crate::error::{AppError, AppResult};

    pub fn send_raw(printer_name: &str, _doc_name: &str, _data: &[u8]) -> AppResult<()> {
        Err(AppError::Hardware(format!(
            "WindowsRaw printer '{printer_name}' is only supported on Windows"
        )))
    }

    pub fn list_printers() -> AppResult<Vec<String>> {
        Ok(Vec::new())
    }
}
