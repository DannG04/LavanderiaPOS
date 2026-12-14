//! Pure integer parser for ASCII weight frames emitted by POS scales.

use crate::error::{AppError, AppResult};

pub const MAX_WEIGHT_GRAMS: i64 = 1_000_000;

/// 1 lb = 453.59237 g -> scaled by 100_000 = 45_359_237.
const GRAMS_PER_LB_NUMERATOR: i128 = 45_359_237;
const GRAMS_PER_LB_DENOMINATOR: i128 = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WeightUnit {
    Kilograms,
    Grams,
    Pounds,
}

/// Parsed weight reading expressed strictly in integer grams.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedFrame {
    pub grams: i64,
    pub stable: bool,
    pub raw: String,
}

/// Parses a raw ASCII scale frame (e.g. `"2.540 kg"`, `"ST,GS,+003.250kg"`, `"1500 g"`, `"10 lb"`)
/// into exact integer grams without floating-point arithmetic.
pub fn parse_weight_frame(raw: &str) -> AppResult<ParsedFrame> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::Hardware("la báscula no devolvió lectura".into()));
    }

    let upper = trimmed.to_ascii_uppercase();
    if upper.starts_with("US,") || upper.starts_with("US ") || upper.contains(",US,") {
        return Err(AppError::Hardware(
            "peso inestable en la báscula; espera a que se estabilice".into(),
        ));
    }
    if upper == "OL"
        || upper.starts_with("OL ")
        || upper.starts_with("OL,")
        || upper.contains("OVER")
    {
        return Err(AppError::Hardware(
            "sobrecarga detectada en la báscula".into(),
        ));
    }

    let (sign, digits_whole, digits_frac, rest) = extract_number(&upper)?;
    if sign < 0 {
        return Err(AppError::Hardware(
            "la báscula reportó un peso negativo; aplica tara".into(),
        ));
    }

    let unit = detect_unit(rest);
    let grams = convert_to_grams(digits_whole, digits_frac, unit)?;
    if grams <= 0 {
        return Err(AppError::Hardware(
            "la báscula reportó 0 kg; coloca la prenda antes de leer".into(),
        ));
    }
    if grams > MAX_WEIGHT_GRAMS {
        return Err(AppError::Hardware(
            "el peso leído excede el límite permitido (1,000 kg)".into(),
        ));
    }

    Ok(ParsedFrame {
        grams,
        stable: true,
        raw: trimmed.to_owned(),
    })
}

fn extract_number(text: &str) -> AppResult<(i8, &str, &str, &str)> {
    let bytes = text.as_bytes();
    let mut start = None;
    for (idx, &b) in bytes.iter().enumerate() {
        if b.is_ascii_digit() {
            start = Some(idx);
            break;
        }
    }
    let Some(num_start) = start else {
        return Err(AppError::Hardware(format!(
            "no se pudo interpretar la lectura de báscula: '{text}'"
        )));
    };

    // Inspect preceding non-whitespace character for a minus sign.
    let mut sign: i8 = 1;
    let prefix = text[..num_start].trim_end();
    if prefix.ends_with('-') {
        sign = -1;
    }

    let mut i = num_start;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    let whole = &text[num_start..i];

    let frac = if i < bytes.len() && (bytes[i] == b'.' || bytes[i] == b',') {
        let frac_start = i + 1;
        let mut j = frac_start;
        while j < bytes.len() && bytes[j].is_ascii_digit() {
            j += 1;
        }
        if j > frac_start {
            i = j;
            &text[frac_start..j]
        } else {
            ""
        }
    } else {
        ""
    };

    Ok((sign, whole, frac, &text[i..]))
}

fn detect_unit(rest: &str) -> WeightUnit {
    let token = rest.trim_start();
    if token.starts_with("KG") {
        WeightUnit::Kilograms
    } else if token.starts_with("LB") {
        WeightUnit::Pounds
    } else if token.starts_with('G') && !token.starts_with("GS") {
        WeightUnit::Grams
    } else {
        // Most commercial POS scales default to kilograms when no suffix is emitted.
        WeightUnit::Kilograms
    }
}

fn convert_to_grams(whole_str: &str, frac_str: &str, unit: WeightUnit) -> AppResult<i64> {
    let whole: i128 = whole_str
        .parse()
        .map_err(|_| AppError::Hardware("lectura numérica inválida de báscula".into()))?;

    // Cap fractional digits to 6 to stay well within i128 bounds.
    let frac_capped = if frac_str.len() > 6 {
        &frac_str[..6]
    } else {
        frac_str
    };
    let frac_scale: i128 = 10_i128.pow(u32::try_from(frac_capped.len()).unwrap_or(0));
    let frac_val: i128 = if frac_capped.is_empty() {
        0
    } else {
        frac_capped
            .parse()
            .map_err(|_| AppError::Hardware("fracción numérica inválida de báscula".into()))?
    };

    let scaled_value = whole
        .checked_mul(frac_scale)
        .and_then(|v| v.checked_add(frac_val))
        .ok_or_else(|| AppError::Hardware("desbordamiento en lectura de báscula".into()))?;

    let grams_i128 = match unit {
        WeightUnit::Kilograms => {
            // (scaled_value * 1000) / frac_scale, rounded half-up
            let numerator = scaled_value.checked_mul(1000).ok_or_else(|| {
                AppError::Hardware("desbordamiento en conversión a gramos".into())
            })?;
            (numerator + frac_scale / 2) / frac_scale
        }
        WeightUnit::Grams => (scaled_value + frac_scale / 2) / frac_scale,
        WeightUnit::Pounds => {
            let numerator = scaled_value
                .checked_mul(GRAMS_PER_LB_NUMERATOR)
                .ok_or_else(|| {
                    AppError::Hardware("desbordamiento en conversión de libras".into())
                })?;
            let denom = frac_scale
                .checked_mul(GRAMS_PER_LB_DENOMINATOR)
                .ok_or_else(|| {
                    AppError::Hardware("desbordamiento en conversión de libras".into())
                })?;
            (numerator + denom / 2) / denom
        }
    };

    i64::try_from(grams_i128)
        .map_err(|_| AppError::Hardware("el peso leído excede el rango soportado".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_kilograms_with_exact_integer_grams() {
        let parsed = parse_weight_frame("  2.540 kg\r\n").unwrap();
        assert_eq!(parsed.grams, 2540);
        assert!(parsed.stable);

        let two_dec = parse_weight_frame("0.25kg").unwrap();
        assert_eq!(two_dec.grams, 250);

        let whole = parse_weight_frame("4 kg").unwrap();
        assert_eq!(whole.grams, 4000);
    }

    #[test]
    fn parses_cas_and_torrey_prefixed_frames() {
        let cas = parse_weight_frame("ST,GS,+003.250kg\r\n").unwrap();
        assert_eq!(cas.grams, 3250);
        assert!(cas.stable);

        let torrey = parse_weight_frame("  1.050 kg\r").unwrap();
        assert_eq!(torrey.grams, 1050);
        assert!(torrey.stable);
    }

    #[test]
    fn parses_grams_and_converts_pounds_with_integer_half_up_rounding() {
        let grams = parse_weight_frame("1500 g\r\n").unwrap();
        assert_eq!(grams.grams, 1500);

        // 10.00 lb = 4535.9237 g -> 4536 g
        let pounds = parse_weight_frame("10.00 lb\r\n").unwrap();
        assert_eq!(pounds.grams, 4536);
    }

    #[test]
    fn rejects_unstable_negative_zero_overload_and_garbage_frames() {
        assert!(parse_weight_frame("US,GS,+001.200kg\r\n").is_err());
        assert!(parse_weight_frame("-0.500 kg\r\n").is_err());
        assert!(parse_weight_frame("0.000 kg\r\n").is_err());
        assert!(parse_weight_frame("OL\r\n").is_err());
        assert!(parse_weight_frame("   \r\n").is_err());
        assert!(parse_weight_frame("1500.000 kg\r\n").is_err());
    }
}
