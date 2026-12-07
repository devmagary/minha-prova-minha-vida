use serde::{Deserialize, Serialize};

pub const LABELS_MC: [&str; 8] = ["a", "b", "c", "d", "e", "f", "g", "h"];
pub const PX_PER_MM: f32 = 12.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectiveQuestionSpec {
    pub order: u32,
    #[serde(rename = "type")]
    pub question_type: String,
    #[serde(rename = "nItems")]
    pub n_items: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BubbleCoord {
    pub label: String,
    pub u: f32,
    pub v: f32,
    pub r_u: f32,
    pub r_v: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmrRowSpec {
    pub question_order: u32,
    pub question_type: String,
    pub sub_item_index: usize,
    pub row_label: String,
    #[serde(default)]
    pub label_u: f32,
    pub bubbles: Vec<BubbleCoord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmrLayoutSpec {
    pub card_w_mm: f32,
    pub card_h_mm: f32,
    pub fid_ox_mm: f32,
    pub fid_oy_mm: f32,
    pub fid_span_w_mm: f32,
    pub fid_span_h_mm: f32,
    pub fid_size_mm: f32,
    pub aspect_ratio: f32,
    pub rows: Vec<OmrRowSpec>,
}

/// Fonte unica de verdade geometrica compartilhada entre PDF Typst e OMR.
/// Ate 16 linhas mantem geometria 1-coluna 100% identica a V1; acima de 16 linhas
/// usa grade de 2 colunas lado a lado para comportar 40-60+ questoes com folga.
pub fn compute_omr_layout(objective_questions: &[ObjectiveQuestionSpec]) -> OmrLayoutSpec {
    let fid_size_mm: f32 = 5.0;
    let fid_ox_mm: f32 = 43.0;
    let fid_oy_mm: f32 = 6.8;

    let mut flat_rows: Vec<(u32, String, usize, String, Vec<String>)> = Vec::new();
    for q in objective_questions {
        if q.question_type == "mc" {
            let n = q.n_items.clamp(2, 8);
            let labels = LABELS_MC[..n].iter().map(|s| (*s).to_string()).collect();
            flat_rows.push((q.order, "mc".to_string(), 0, format!("Q.{}:", q.order), labels));
        } else if q.question_type == "tf" {
            let n = q.n_items.clamp(1, 8);
            for sub in 0..n {
                flat_rows.push((
                    q.order,
                    "tf".to_string(),
                    sub,
                    format!("Q.{}{}:", q.order, LABELS_MC[sub]),
                    vec!["V".to_string(), "F".to_string()],
                ));
            }
        }
    }

    let total_rows = flat_rows.len().max(1);
    let pad_top_mm: f32 = 9.0;
    let pad_bottom_mm: f32 = 6.5;

    if total_rows <= 16 {
        let fid_span_w_mm: f32 = 74.0;
        let row_pitch_mm: f32 = 5.2;
        let fid_span_h_mm = (pad_top_mm + (total_rows as f32) * row_pitch_mm + pad_bottom_mm).max(29.0);
        let card_w_mm = fid_ox_mm + fid_span_w_mm + 5.5; // 122.5 mm
        let card_h_mm = (fid_oy_mm + fid_span_h_mm + 5.5).max(44.0);

        let bubble_r_mm: f32 = 1.62;
        let x_start_rel: f32 = 18.8;
        let col_step_mm: f32 = 6.8;
        let label_u = 14.5 / fid_span_w_mm;

        let mut rows = Vec::with_capacity(flat_rows.len());
        for (r_idx, (order, qtype, sub_idx, row_label, labels)) in flat_rows.into_iter().enumerate() {
            let y_rel = pad_top_mm + (r_idx as f32 + 0.5) * row_pitch_mm;
            let v = y_rel / fid_span_h_mm;
            let mut bubbles = Vec::with_capacity(labels.len());
            for (c_idx, lbl) in labels.into_iter().enumerate() {
                let x_rel = x_start_rel + (c_idx as f32) * col_step_mm;
                bubbles.push(BubbleCoord {
                    label: lbl,
                    u: x_rel / fid_span_w_mm,
                    v,
                    r_u: bubble_r_mm / fid_span_w_mm,
                    r_v: bubble_r_mm / fid_span_h_mm,
                });
            }
            rows.push(OmrRowSpec {
                question_order: order,
                question_type: qtype,
                sub_item_index: sub_idx,
                row_label,
                label_u,
                bubbles,
            });
        }

        return OmrLayoutSpec {
            card_w_mm,
            card_h_mm,
            fid_ox_mm,
            fid_oy_mm,
            fid_span_w_mm,
            fid_span_h_mm,
            fid_size_mm,
            aspect_ratio: fid_span_w_mm / fid_span_h_mm,
            rows,
        };
    }

    // 17+ linhas: 2 colunas lado a lado dentro do quadro fiducial
    let rows_per_col = total_rows.div_ceil(2);
    let max_bubbles = flat_rows.iter().map(|r| r.4.len()).max().unwrap_or(5).clamp(2, 8);
    let bubble_r_mm: f32 = if rows_per_col <= 20 { 1.50 } else { 1.38 };
    let row_pitch_mm: f32 = if rows_per_col <= 14 {
        5.0
    } else if rows_per_col <= 22 {
        4.6
    } else {
        4.2
    };
    let col_step_mm: f32 = if max_bubbles <= 5 { 5.8 } else { 5.2 };

    let col0_label_x: f32 = 14.5;
    let col0_x_start: f32 = 18.0;
    let col_bubbles_span = (max_bubbles.saturating_sub(1) as f32) * col_step_mm;
    let col1_label_x: f32 = col0_x_start + col_bubbles_span + 8.0 + 11.5;
    let col1_x_start: f32 = col1_label_x + 3.5;

    let fid_span_w_mm = (col1_x_start + col_bubbles_span + 8.8).max(96.0);
    let fid_span_h_mm = (pad_top_mm + (rows_per_col as f32) * row_pitch_mm + pad_bottom_mm).max(29.0);
    let card_w_mm = fid_ox_mm + fid_span_w_mm + 5.5;
    let card_h_mm = (fid_oy_mm + fid_span_h_mm + 5.5).max(44.0);

    let mut rows = Vec::with_capacity(flat_rows.len());
    for (r_idx, (order, qtype, sub_idx, row_label, labels)) in flat_rows.into_iter().enumerate() {
        let col = r_idx / rows_per_col;
        let row_in_col = r_idx % rows_per_col;
        let y_rel = pad_top_mm + (row_in_col as f32 + 0.5) * row_pitch_mm;
        let v = y_rel / fid_span_h_mm;
        let (label_x, x_start_rel) = if col == 0 {
            (col0_label_x, col0_x_start)
        } else {
            (col1_label_x, col1_x_start)
        };
        let mut bubbles = Vec::with_capacity(labels.len());
        for (c_idx, lbl) in labels.into_iter().enumerate() {
            let x_rel = x_start_rel + (c_idx as f32) * col_step_mm;
            bubbles.push(BubbleCoord {
                label: lbl,
                u: x_rel / fid_span_w_mm,
                v,
                r_u: bubble_r_mm / fid_span_w_mm,
                r_v: bubble_r_mm / fid_span_h_mm,
            });
        }
        rows.push(OmrRowSpec {
            question_order: order,
            question_type: qtype,
            sub_item_index: sub_idx,
            row_label,
            label_u: label_x / fid_span_w_mm,
            bubbles,
        });
    }

    OmrLayoutSpec {
        card_w_mm,
        card_h_mm,
        fid_ox_mm,
        fid_oy_mm,
        fid_span_w_mm,
        fid_span_h_mm,
        fid_size_mm,
        aspect_ratio: fid_span_w_mm / fid_span_h_mm,
        rows,
    }
}
