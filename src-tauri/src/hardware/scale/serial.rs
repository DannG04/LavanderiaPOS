//! RS-232 / USB-Serial POS scale driver backed by `serialport`.

use std::io::{Read, Write};
use std::time::Duration;

use serialport::SerialPortType;

use crate::error::{AppError, AppResult};

use super::parser::parse_weight_frame;
use super::{Scale, ScaleDriver, ScaleProtocol, ScaleReading, SerialPortInfo};

const READ_TIMEOUT: Duration = Duration::from_millis(1500);
const MAX_FRAME_BYTES: usize = 256;

#[derive(Debug, Clone)]
pub struct SerialScale {
    port_name: String,
    baud_rate: u32,
    protocol: ScaleProtocol,
}

impl SerialScale {
    pub fn new(port_name: String, baud_rate: u32, protocol: ScaleProtocol) -> Self {
        Self {
            port_name,
            baud_rate,
            protocol,
        }
    }
}

impl Scale for SerialScale {
    fn read_weight(&self) -> AppResult<ScaleReading> {
        let mut port = serialport::new(&self.port_name, self.baud_rate)
            .timeout(READ_TIMEOUT)
            .open()
            .map_err(|err| {
                AppError::Hardware(format!(
                    "no se pudo abrir el puerto serial '{}': {err}",
                    self.port_name
                ))
            })?;

        let frame = exchange_frame(port.as_mut(), self.protocol)?;
        let parsed = parse_weight_frame(&frame)?;

        Ok(ScaleReading {
            grams: parsed.grams,
            stable: parsed.stable,
            raw: parsed.raw,
            driver: ScaleDriver::Serial,
            simulated: false,
        })
    }
}

/// Lists available OS serial ports (COM ports on Windows, `/dev/tty*` on Unix).
pub fn list_serial_ports() -> AppResult<Vec<SerialPortInfo>> {
    let ports = serialport::available_ports().map_err(|err| {
        AppError::Hardware(format!("no se pudieron listar los puertos seriales: {err}"))
    })?;

    let mut result: Vec<SerialPortInfo> = ports
        .into_iter()
        .map(|port| {
            let description = match port.port_type {
                SerialPortType::UsbPort(info) => match (info.manufacturer, info.product) {
                    (Some(m), Some(p)) if !m.trim().is_empty() && !p.trim().is_empty() => {
                        format!("{m} — {p}")
                    }
                    (_, Some(p)) if !p.trim().is_empty() => p,
                    (Some(m), _) if !m.trim().is_empty() => m,
                    _ => "Adaptador USB-Serial".into(),
                },
                SerialPortType::PciPort => "Puerto serial PCI / placa base".into(),
                SerialPortType::BluetoothPort => "Puerto serial Bluetooth".into(),
                SerialPortType::Unknown => "Puerto serial estándar".into(),
            };
            SerialPortInfo {
                name: port.port_name,
                description,
            }
        })
        .collect();

    result.sort_by_key(|a| a.name.to_lowercase());
    Ok(result)
}

/// Sends an optional protocol poll byte and reads the first non-empty ASCII line.
fn exchange_frame<T: Read + Write + ?Sized>(
    stream: &mut T,
    protocol: ScaleProtocol,
) -> AppResult<String> {
    if let Some(cmd) = protocol.poll_command() {
        stream.write_all(cmd).map_err(|err| {
            AppError::Hardware(format!("error al solicitar lectura a la báscula: {err}"))
        })?;
        let _ = stream.flush();
    }

    let mut line = Vec::with_capacity(64);
    let mut byte = [0u8; 1];

    for _ in 0..MAX_FRAME_BYTES {
        match stream.read(&mut byte) {
            Ok(0) => break,
            Ok(_) => {
                let ch = byte[0];
                if ch == b'\r' || ch == b'\n' {
                    if !line.is_empty() {
                        break;
                    }
                    continue;
                }
                line.push(ch);
            }
            Err(err) if err.kind() == std::io::ErrorKind::TimedOut => {
                if !line.is_empty() {
                    break;
                }
                return Err(AppError::Hardware(
                    "tiempo de espera agotado al leer la báscula; verifica el cable y el protocolo"
                        .into(),
                ));
            }
            Err(err) => {
                return Err(AppError::Hardware(format!(
                    "error al leer del puerto serial: {err}"
                )));
            }
        }
    }

    if line.is_empty() {
        return Err(AppError::Hardware(
            "la báscula no envió datos; verifica que esté encendida y en modo serial".into(),
        ));
    }

    Ok(String::from_utf8_lossy(&line).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    struct FakeSerial {
        written: Vec<u8>,
        response: Cursor<Vec<u8>>,
    }

    impl FakeSerial {
        fn new(response: &[u8]) -> Self {
            Self {
                written: Vec::new(),
                response: Cursor::new(response.to_vec()),
            }
        }
    }

    impl Read for FakeSerial {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            self.response.read(buf)
        }
    }

    impl Write for FakeSerial {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.written.extend_from_slice(buf);
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn torrey_protocol_sends_poll_byte_and_reads_line() {
        let mut fake = FakeSerial::new(b"\r\n  2.750 kg\r\n");
        let frame = exchange_frame(&mut fake, ScaleProtocol::Torrey).unwrap();
        assert_eq!(fake.written, b"P");
        let parsed = parse_weight_frame(&frame).unwrap();
        assert_eq!(parsed.grams, 2750);
    }

    #[test]
    fn cas_protocol_sends_w_poll_and_parses_stable_frame() {
        let mut fake = FakeSerial::new(b"ST,GS,+004.125kg\r\n");
        let frame = exchange_frame(&mut fake, ScaleProtocol::Cas).unwrap();
        assert_eq!(fake.written, b"W");
        let parsed = parse_weight_frame(&frame).unwrap();
        assert_eq!(parsed.grams, 4125);
    }

    #[test]
    fn generic_protocol_reads_stream_without_sending_poll() {
        let mut fake = FakeSerial::new(b"1.800 kg\n");
        let frame = exchange_frame(&mut fake, ScaleProtocol::Generic).unwrap();
        assert!(fake.written.is_empty());
        let parsed = parse_weight_frame(&frame).unwrap();
        assert_eq!(parsed.grams, 1800);
    }
}
