pub mod annotate;
pub mod bubbles;
pub mod fiducials;
pub mod geometry;
pub mod models;
pub mod qr;

#[cfg(feature = "wasm")]
pub mod wasm;

use image::{DynamicImage, GrayImage};

use annotate::render_annotated_jpeg_base64;
use bubbles::{evaluate_all_questions, ink_sensitive_gray};
use fiducials::{collect_square_candidates, select_fiducial_quad, warp_perspective_rgb};
use geometry::{compute_omr_layout, ObjectiveQuestionSpec, PX_PER_MM};
use models::{parse_qr_questions_and_meta, OmrGradeOptions, OmrGradeResponse, QuickDetectResult};
use qr::{detect_qr_code, verify_qr_payload};

fn decode_rgb_and_ink_gray(image_bytes: &[u8]) -> Result<(image::RgbImage, GrayImage), String> {
    let img: DynamicImage = image::load_from_memory(image_bytes)
        .map_err(|_| "Nao foi possivel decodificar a imagem enviada.".to_string())?;
    let rgb = img.to_rgb8();
    let gray = ink_sensitive_gray(&rgb);
    Ok((rgb, gray))
}

pub fn grade_image(image_bytes: &[u8], options: &OmrGradeOptions) -> OmrGradeResponse {
    let (img_rgb, gray) = match decode_rgb_and_ink_gray(image_bytes) {
        Ok(pair) => pair,
        Err(msg) => return OmrGradeResponse::failure(None, false, Some("decode_error".into()), false, msg),
    };

    let Some((qr_raw, qr_quad)) = detect_qr_code(&gray) else {
        return OmrGradeResponse::failure(
            None,
            false,
            Some("qr_not_found".into()),
            false,
            "Nao foi possivel localizar ou decodificar o QR Code na imagem.",
        );
    };

    let (qr_ok, payload_opt, qr_err) =
        verify_qr_payload(&qr_raw, options.qr_hmac_secret.as_deref());
    let Some(payload) = payload_opt.filter(|_| qr_ok) else {
        return OmrGradeResponse::failure(
            Some(qr_raw),
            false,
            qr_err.clone().or_else(|| Some("qr_invalid".into())),
            false,
            format!(
                "Assinatura ou formato do QR Code invalido ({}).",
                qr_err.unwrap_or_else(|| "qr_invalid".into())
            ),
        );
    };

    let (variation_code, student, tf_mode, all_questions) =
        parse_qr_questions_and_meta(&payload, options);
    let job_code = payload
        .get("jc")
        .or_else(|| payload.get("jobCode"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let objective_qs: Vec<ObjectiveQuestionSpec> = all_questions
        .iter()
        .filter(|q| q.question_type == "mc" || q.question_type == "tf")
        .map(|q| ObjectiveQuestionSpec {
            order: q.order,
            question_type: q.question_type.clone(),
            n_items: q.n_items,
        })
        .collect();
    let spec = compute_omr_layout(&objective_qs);

    let candidates = collect_square_candidates(&gray, Some(&qr_quad));
    let Some(fid_quad) = select_fiducial_quad(&candidates, &spec, Some(&qr_quad)) else {
        let mut resp = OmrGradeResponse::failure(
            Some(qr_raw),
            true,
            None,
            false,
            "QR validado, mas os 4 marcadores fiduciais OMR nao foram detectados com seguranca.",
        );
        resp.variation_code = variation_code;
        resp.job_code = job_code;
        resp.student = student;
        return resp;
    };

    let warp_w = (spec.fid_span_w_mm * PX_PER_MM).round() as u32;
    let warp_h = (spec.fid_span_h_mm * PX_PER_MM).round() as u32;
    let Some(warped_rgb) = warp_perspective_rgb(&img_rgb, fid_quad, warp_w, warp_h) else {
        let mut resp = OmrGradeResponse::failure(
            Some(qr_raw),
            true,
            None,
            false,
            "Falha ao calcular transformacao de perspectiva dos 4 fiduciais.",
        );
        resp.variation_code = variation_code;
        resp.job_code = job_code;
        resp.student = student;
        return resp;
    };

    let warped_gray = ink_sensitive_gray(&warped_rgb);
    let (questions, objective_score, max_objective_score, needs_review, visuals) =
        evaluate_all_questions(&warped_gray, &spec, &all_questions, &tf_mode);

    let annotated_image_base64 = render_annotated_jpeg_base64(&warped_rgb, &visuals);

    OmrGradeResponse {
        success: true,
        variation_code,
        job_code,
        qr_raw: Some(qr_raw),
        qr_valid: true,
        qr_reason: None,
        fiducials_found: true,
        student,
        objective_score,
        max_objective_score,
        needs_review,
        questions,
        annotated_image_base64,
        warnings: Vec::new(),
    }
}

/// Deteccao rapida (sem warp/leitura de bolhas) para orientar auto-captura no celular.
pub fn detect_qr_and_fiducials(image_bytes: &[u8], secret: Option<&str>) -> QuickDetectResult {
    let Ok((_rgb, gray)) = decode_rgb_and_ink_gray(image_bytes) else {
        return QuickDetectResult {
            qr_found: false,
            qr_valid: false,
            variation_code: None,
            fiducials_found: false,
            qr_quad: None,
            fiducial_quad: None,
            ready_to_capture: false,
        };
    };

    let Some((qr_raw, qr_quad)) = detect_qr_code(&gray) else {
        return QuickDetectResult {
            qr_found: false,
            qr_valid: false,
            variation_code: None,
            fiducials_found: false,
            qr_quad: None,
            fiducial_quad: None,
            ready_to_capture: false,
        };
    };

    let (qr_valid, payload_opt, _) = verify_qr_payload(&qr_raw, secret);
    let Some(payload) = payload_opt.filter(|_| qr_valid) else {
        return QuickDetectResult {
            qr_found: true,
            qr_valid: false,
            variation_code: None,
            fiducials_found: false,
            qr_quad: Some(qr_quad),
            fiducial_quad: None,
            ready_to_capture: false,
        };
    };

    let opts = OmrGradeOptions::default();
    let (variation_code, _, _, all_questions) = parse_qr_questions_and_meta(&payload, &opts);
    let objective_qs: Vec<ObjectiveQuestionSpec> = all_questions
        .iter()
        .filter(|q| q.question_type == "mc" || q.question_type == "tf")
        .map(|q| ObjectiveQuestionSpec {
            order: q.order,
            question_type: q.question_type.clone(),
            n_items: q.n_items,
        })
        .collect();
    let spec = compute_omr_layout(&objective_qs);
    let candidates = collect_square_candidates(&gray, Some(&qr_quad));
    let fid_quad = select_fiducial_quad(&candidates, &spec, Some(&qr_quad));
    let fiducials_found = fid_quad.is_some();

    QuickDetectResult {
        qr_found: true,
        qr_valid: true,
        variation_code,
        fiducials_found,
        qr_quad: Some(qr_quad),
        fiducial_quad: fid_quad,
        ready_to_capture: fiducials_found,
    }
}

pub fn verify_qr_hmac(raw: &str, secret: Option<&str>) -> String {
    let (valid, payload, reason) = verify_qr_payload(raw, secret);
    serde_json::json!({
        "valid": valid,
        "payload": payload,
        "reason": reason,
    })
    .to_string()
}
