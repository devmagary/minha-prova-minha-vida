use wasm_bindgen::prelude::*;

use crate::models::OmrGradeOptions;

#[wasm_bindgen]
pub fn grade_image_wasm(image_bytes: &[u8], options_json: &str) -> String {
    let options: OmrGradeOptions = if options_json.trim().is_empty() {
        OmrGradeOptions::default()
    } else {
        serde_json::from_str(options_json).unwrap_or_default()
    };
    let res = crate::grade_image(image_bytes, &options);
    serde_json::to_string(&res).unwrap_or_else(|e| {
        format!(
            r#"{{"success":false,"qrValid":false,"fiducialsFound":false,"warnings":["Erro ao serializar JSON: {}"]}}"#,
            e
        )
    })
}

#[wasm_bindgen]
pub fn detect_qr_and_fiducials_wasm(image_bytes: &[u8], qr_hmac_secret: &str) -> String {
    let secret = if qr_hmac_secret.trim().is_empty() {
        None
    } else {
        Some(qr_hmac_secret)
    };
    let res = crate::detect_qr_and_fiducials(image_bytes, secret);
    serde_json::to_string(&res).unwrap_or_else(|_| r#"{"readyToCapture":false}"#.to_string())
}

#[wasm_bindgen]
pub fn verify_qr_hmac_wasm(raw: &str, qr_hmac_secret: &str) -> String {
    let secret = if qr_hmac_secret.trim().is_empty() {
        None
    } else {
        Some(qr_hmac_secret)
    };
    crate::verify_qr_hmac(raw, secret)
}
