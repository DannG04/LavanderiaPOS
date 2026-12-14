//! TCP raw network printer driver (typically port 9100 for ESC/POS printers).

use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use crate::error::{AppError, AppResult};

use super::Printer;

const DEFAULT_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const DEFAULT_WRITE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct NetworkPrinter {
    host: String,
    port: u16,
    connect_timeout: Duration,
    write_timeout: Duration,
}

impl NetworkPrinter {
    pub fn new(host: String, port: u16) -> Self {
        Self {
            host,
            port,
            connect_timeout: DEFAULT_CONNECT_TIMEOUT,
            write_timeout: DEFAULT_WRITE_TIMEOUT,
        }
    }
}

impl Printer for NetworkPrinter {
    fn write_raw(&self, _doc_name: &str, data: &[u8]) -> AppResult<()> {
        let target = format!("{}:{}", self.host, self.port);
        let mut addrs = target.to_socket_addrs().map_err(|err| {
            AppError::Hardware(format!("cannot resolve printer '{target}': {err}"))
        })?;

        let mut last_err = None;
        let mut connected = None;
        for addr in &mut addrs {
            match TcpStream::connect_timeout(&addr, self.connect_timeout) {
                Ok(stream) => {
                    connected = Some(stream);
                    break;
                }
                Err(err) => last_err = Some(err),
            }
        }

        let mut stream = match connected {
            Some(stream) => stream,
            None => {
                let detail = last_err
                    .map(|e| e.to_string())
                    .unwrap_or_else(|| "no address resolved".to_owned());
                return Err(AppError::Hardware(format!(
                    "cannot connect to network printer '{target}': {detail}"
                )));
            }
        };

        stream
            .set_write_timeout(Some(self.write_timeout))
            .map_err(|err| AppError::Hardware(format!("failed to configure TCP timeout: {err}")))?;

        stream
            .write_all(data)
            .and_then(|()| stream.flush())
            .map_err(|err| {
                AppError::Hardware(format!(
                    "failed writing to network printer '{target}': {err}"
                ))
            })
    }
}

#[cfg(test)]
mod tests {
    use std::io::Read;
    use std::net::TcpListener;
    use std::thread;

    use super::*;
    use crate::hardware::printer::escpos;

    #[test]
    fn sends_raw_ticket_and_drawer_bytes_over_tcp() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();

        let server = thread::spawn(move || {
            let mut received = Vec::new();
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = Vec::new();
                stream.read_to_end(&mut buf).unwrap();
                received.push(buf);
            }
            received
        });

        let printer = NetworkPrinter::new("127.0.0.1".into(), port);
        printer.write_raw("Ticket", b"\x1B@Hola").unwrap();
        printer.open_drawer().unwrap();

        let received = server.join().unwrap();
        assert_eq!(received[0], b"\x1B@Hola");
        assert_eq!(received[1], escpos::CASH_DRAWER_KICK);
    }

    #[test]
    fn returns_hardware_error_when_host_is_unreachable() {
        let printer = NetworkPrinter {
            host: "127.0.0.1".into(),
            port: 1,
            connect_timeout: Duration::from_millis(200),
            write_timeout: Duration::from_millis(200),
        };
        let err = printer.write_raw("Ticket", b"test").unwrap_err();
        assert!(matches!(err, AppError::Hardware(_)));
    }
}
