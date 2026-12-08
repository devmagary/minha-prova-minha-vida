use std::fmt::Write as _;

use omr_core_rs::geometry::{compute_omr_layout, ObjectiveQuestionSpec, OmrLayoutSpec};
use qrcode::{Color as QrColor, EcLevel, QrCode};

use crate::models::{AnswerSheetQuestionSpec, VariationQuestionModel};

pub fn normalize_omr_questions_from_variation(
    questions: &[VariationQuestionModel],
) -> Vec<ObjectiveQuestionSpec> {
    let mut out = Vec::new();
    for q in questions {
        if q.question_type != "mc" && q.question_type != "tf" {
            continue;
        }
        let n_items = if q.question_type == "mc" {
            let raw = if q.options.is_empty() { 5 } else { q.options.len() };
            raw.clamp(2, 8)
        } else {
            let raw = if q.options.is_empty() { 2 } else { q.options.len() };
            raw.clamp(1, 8)
        };
        out.push(ObjectiveQuestionSpec {
            order: q.order,
            question_type: q.question_type.clone(),
            n_items,
        });
    }
    out
}

pub fn normalize_omr_questions_from_spec(
    specs: &[AnswerSheetQuestionSpec],
) -> Vec<ObjectiveQuestionSpec> {
    let mut out = Vec::new();
    for q in specs {
        if q.question_type != "mc" && q.question_type != "tf" {
            continue;
        }
        let n_items = if q.question_type == "mc" {
            let raw = if q.n_items == 0 { 5 } else { q.n_items };
            raw.clamp(2, 8)
        } else {
            let raw = if q.n_items == 0 { 2 } else { q.n_items };
            raw.clamp(1, 8)
        };
        out.push(ObjectiveQuestionSpec {
            order: q.order,
            question_type: q.question_type.clone(),
            n_items,
        });
    }
    out
}

fn generate_qr_svg_path(qr_text: &str) -> (usize, String) {
    let code = QrCode::with_error_correction_level(qr_text.as_bytes(), EcLevel::M)
        .unwrap_or_else(|_| QrCode::new(b"MPMV").expect("fallback qr"));
    let width = code.width();
    let border = 2usize;
    let dim = width + border * 2;
    let mut rects = String::with_capacity(width * width * 8);
    for r in 0..width {
        for c in 0..width {
            if code[(c, r)] == QrColor::Dark {
                let _ = write!(rects, "M{},{}h1v1h-1z", c + border, r + border);
            }
        }
    }
    (dim, rects)
}

fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

pub fn render_omr_block_svg(
    variation_code: &str,
    qr_text: &str,
    objective_questions: &[ObjectiveQuestionSpec],
    instruction_text: &str,
    student_label: Option<&str>,
) -> (String, OmrLayoutSpec) {
    let spec = compute_omr_layout(objective_questions);
    let (qr_dim, qr_path) = generate_qr_svg_path(qr_text);

    let w = spec.card_w_mm;
    let h = spec.card_h_mm;
    let ox = spec.fid_ox_mm;
    let oy = spec.fid_oy_mm;
    let sw = spec.fid_span_w_mm;
    let sh = spec.fid_span_h_mm;
    let half_fid = spec.fid_size_mm / 2.0;

    let qr_box_mm: f32 = 31.0;
    let qr_x: f32 = 4.0;
    let qr_y: f32 = 5.5;
    let qr_scale = qr_box_mm / (qr_dim as f32);

    let mut parts: Vec<String> = vec![
        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w:.2}mm\" height=\"{h:.2}mm\" viewBox=\"0 0 {w:.2} {h:.2}\">"
        ),
        format!(
            "<rect x=\"0.2\" y=\"0.2\" width=\"{:.2}\" height=\"{:.2}\" rx=\"1.2\" fill=\"#ffffff\" stroke=\"#333333\" stroke-width=\"0.35\"/>",
            w - 0.4,
            h - 0.4
        ),
        format!(
            "<rect x=\"{qr_x:.2}\" y=\"{qr_y:.2}\" width=\"{qr_box_mm:.2}\" height=\"{qr_box_mm:.2}\" fill=\"#ffffff\"/>"
        ),
        format!(
            "<g transform=\"translate({qr_x:.3},{qr_y:.3}) scale({qr_scale:.5})\">"
        ),
        format!("<path d=\"{qr_path}\" fill=\"#000000\"/>"),
        "</g>".to_string(),
        format!(
            "<text x=\"{:.2}\" y=\"{:.2}\" font-family=\"sans-serif\" font-size=\"2.3\" font-weight=\"bold\" text-anchor=\"middle\" fill=\"#111111\">Prova: {}</text>",
            qr_x + qr_box_mm / 2.0,
            qr_y + qr_box_mm + 3.4,
            xml_escape(variation_code)
        ),
    ];

    if let Some(lbl) = student_label.filter(|s| !s.is_empty()) {
        let short_lbl = truncate_chars(lbl, 26);
        parts.push(format!(
            "<text x=\"{:.2}\" y=\"{:.2}\" font-family=\"sans-serif\" font-size=\"1.9\" text-anchor=\"middle\" fill=\"#444444\">{}</text>",
            qr_x + qr_box_mm / 2.0,
            qr_y + qr_box_mm + 6.2,
            xml_escape(&short_lbl)
        ));
    }

    let hint_short = truncate_chars(instruction_text, 72);
    parts.push(format!(
        "<text x=\"{:.2}\" y=\"{:.2}\" font-family=\"sans-serif\" font-size=\"2.0\" text-anchor=\"middle\" fill=\"#333333\">{}</text>",
        ox + sw / 2.0,
        oy - 3.6,
        xml_escape(&hint_short)
    ));

    // 4 black fiducial squares (TL, TR, BL, BR)
    for (fx, fy) in [(ox, oy), (ox + sw, oy), (ox, oy + sh), (ox + sw, oy + sh)] {
        parts.push(format!(
            "<rect x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" fill=\"#000000\"/>",
            fx - half_fid,
            fy - half_fid,
            spec.fid_size_mm,
            spec.fid_size_mm
        ));
    }

    let label_font_mm = if spec.rows.len() > 16 { "2.15" } else { "2.4" };
    for row in &spec.rows {
        let Some(first_bubble) = row.bubbles.first() else {
            continue;
        };
        let y_mm = oy + first_bubble.v * sh;
        let label_x = if row.label_u > 0.0 {
            ox + row.label_u * sw
        } else {
            ox + 14.5
        };
        parts.push(format!(
            "<text x=\"{label_x:.2}\" y=\"{:.2}\" font-family=\"sans-serif\" font-size=\"{label_font_mm}\" font-weight=\"bold\" text-anchor=\"end\" fill=\"#111111\">{}</text>",
            y_mm + 0.85,
            xml_escape(&row.row_label)
        ));
        for b in &row.bubbles {
            let x_mm = ox + b.u * sw;
            let r_mm = b.r_u * sw;
            parts.push(format!(
                "<circle cx=\"{x_mm:.2}\" cy=\"{y_mm:.2}\" r=\"{r_mm:.2}\" fill=\"#ffffff\" stroke=\"#333333\" stroke-width=\"0.28\"/>"
            ));
            parts.push(format!(
                "<text x=\"{x_mm:.2}\" y=\"{:.2}\" font-family=\"sans-serif\" font-size=\"1.85\" text-anchor=\"middle\" fill=\"#888888\">{}</text>",
                y_mm + 0.72,
                xml_escape(&b.label)
            ));
        }
    }

    parts.push("</svg>".to_string());
    (parts.join("\n"), spec)
}
