use image::{GrayImage, RgbImage};

use crate::geometry::OmrLayoutSpec;
use crate::models::{CanonicalQuestion, OmrQuestionGrade};

/// Canal de intensidade otimizado para tinta preta e caneta esferografica azul.
pub fn ink_sensitive_gray(rgb: &RgbImage) -> GrayImage {
    let (w, h) = rgb.dimensions();
    let raw = rgb.as_raw();
    let mut out = vec![0u8; (w * h) as usize];
    for (i, px) in raw.chunks_exact(3).enumerate() {
        // Reduz o peso do canal azul para que caneta azul apareca quase tao escura quanto preta
        let val = 0.50 * (px[0] as f32) + 0.45 * (px[1] as f32) + 0.05 * (px[2] as f32);
        out[i] = val.round().clamp(0.0, 255.0) as u8;
    }
    GrayImage::from_raw(w, h, out).expect("ink gray mismatch")
}

fn percentile_band_paper_white(gray: &GrayImage, y_center: f32, half_band: f32) -> f32 {
    let (w, h) = gray.dimensions();
    let y0 = ((y_center - half_band).floor().max(0.0) as u32).min(h.saturating_sub(1));
    let y1 = ((y_center + half_band).ceil().max(1.0) as u32).min(h);
    let raw = gray.as_raw();

    let mut hist = [0u32; 256];
    let mut count = 0u32;
    for y in y0..y1 {
        let off = (y * w) as usize;
        for x in 0..w {
            hist[raw[off + x as usize] as usize] += 1;
            count += 1;
        }
    }
    if count == 0 {
        return 220.0;
    }
    let target = (count as f32 * 0.90) as u32;
    let mut acc = 0u32;
    for (val, &c) in hist.iter().enumerate() {
        acc += c;
        if acc >= target {
            return val as f32;
        }
    }
    220.0
}

fn local_bubble_paper_white(
    gray: &GrayImage,
    cx: f32,
    cy: f32,
    r_px: f32,
    fallback_row_white: f32,
) -> f32 {
    let (w, h) = gray.dimensions();
    let raw = gray.as_raw();
    let r_in = (r_px * 1.15).powi(2);
    let r_out = (r_px * 2.1).powi(2);
    let x0 = (cx - r_px * 2.1).floor().max(0.0) as u32;
    let x1 = (cx + r_px * 2.1).ceil().min(w as f32) as u32;
    let y0 = (cy - r_px * 2.1).floor().max(0.0) as u32;
    let y1 = (cy + r_px * 2.1).ceil().min(h as f32) as u32;

    let mut samples: Vec<u8> = Vec::with_capacity(64);
    for y in y0..y1 {
        let dy = y as f32 - cy;
        let off = (y * w) as usize;
        for x in x0..x1 {
            let dx = x as f32 - cx;
            let d2 = dx * dx + dy * dy;
            if d2 >= r_in && d2 <= r_out {
                samples.push(raw[off + x as usize]);
            }
        }
    }
    if samples.len() < 12 {
        return fallback_row_white;
    }
    samples.sort_unstable();
    let p80 = samples[(samples.len() * 4) / 5] as f32;
    p80.max(85.0)
}

pub fn evaluate_bubble_fill(
    gray: &GrayImage,
    local_white: f32,
    cx: f32,
    cy: f32,
    r_px: f32,
) -> f32 {
    let (w, h) = gray.dimensions();
    let raw = gray.as_raw();
    let inner_r = (r_px * 0.72).max(2.5);
    let x0 = (cx - inner_r - 1.0).floor().max(0.0) as u32;
    let x1 = (cx + inner_r + 2.0).ceil().min(w as f32) as u32;
    let y0 = (cy - inner_r - 1.0).floor().max(0.0) as u32;
    let y1 = (cy + inner_r + 2.0).ceil().min(h as f32) as u32;
    if x1 <= x0 || y1 <= y0 {
        return 0.0;
    }

    let dark_thresh = (local_white * 0.64).max(70.0);
    let inner_r2 = inner_r * inner_r;
    let mut total = 0u32;
    let mut dark_count = 0u32;
    let mut sum_pix = 0.0f32;

    for y in y0..y1 {
        let dy = y as f32 - cy;
        let off = (y * w) as usize;
        for x in x0..x1 {
            let dx = x as f32 - cx;
            if dx * dx + dy * dy <= inner_r2 {
                let p = raw[off + x as usize] as f32;
                total += 1;
                sum_pix += p;
                if p < dark_thresh {
                    dark_count += 1;
                }
            }
        }
    }

    if total == 0 {
        return 0.0;
    }
    let dark_fraction = dark_count as f32 / total as f32;
    let mean_pix = sum_pix / total as f32;
    let mean_darkness = (1.0 - (mean_pix / local_white.max(90.0))).clamp(0.0, 1.0);
    0.7 * dark_fraction + 0.3 * mean_darkness
}

#[derive(Debug, Clone)]
pub struct BubbleVisualMark {
    pub cx: f32,
    pub cy: f32,
    pub r_px: f32,
    pub marked: bool,
    pub correct: bool,
    pub highlight_expected: bool,
}

pub fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round4(v: f32) -> f64 {
    ((v as f64) * 10000.0).round() / 10000.0
}

pub(crate) fn evaluate_all_questions(
    warped_gray: &GrayImage,
    spec: &OmrLayoutSpec,
    all_questions: &[CanonicalQuestion],
    tf_mode: &str,
) -> (Vec<OmrQuestionGrade>, f64, f64, bool, Vec<BubbleVisualMark>) {
    let (warp_w, warp_h) = warped_gray.dimensions();
    let wf = warp_w as f32;
    let hf = warp_h as f32;

    let fill_threshold = 0.32f32;
    let ambiguous_margin = 0.22f32;

    use std::collections::HashMap;
    let mut row_results: HashMap<(u32, usize), (Vec<f32>, Vec<usize>)> = HashMap::new();
    let mut rows_by_key = HashMap::new();

    for row in &spec.rows {
        rows_by_key.insert((row.question_order, row.sub_item_index), row);
        let y_row = row.bubbles.first().map(|b| b.v * hf).unwrap_or(hf * 0.5);
        let row_white = percentile_band_paper_white(warped_gray, y_row, 28.0);

        let mut ratios = Vec::with_capacity(row.bubbles.len());
        for b in &row.bubbles {
            let cx = b.u * wf;
            let cy = b.v * hf;
            let r_px = b.r_u * wf;
            let local_white = local_bubble_paper_white(warped_gray, cx, cy, r_px, row_white);
            ratios.push(evaluate_bubble_fill(warped_gray, local_white, cx, cy, r_px));
        }

        let mut above: Vec<usize> = ratios
            .iter()
            .enumerate()
            .filter_map(|(idx, &val)| if val >= fill_threshold { Some(idx) } else { None })
            .collect();

        if above.is_empty() && ratios.len() >= 2 {
            let mut best_idx = 0usize;
            let mut best_val = f32::MIN;
            let mut second_val = f32::MIN;
            for (idx, &val) in ratios.iter().enumerate() {
                if val > best_val {
                    second_val = best_val;
                    best_val = val;
                    best_idx = idx;
                } else if val > second_val {
                    second_val = val;
                }
            }
            if best_val >= 0.24 && (best_val - second_val) >= 0.14 {
                above = vec![best_idx];
            }
        } else if above.len() >= 2 {
            let mut sorted = ratios.clone();
            sorted.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
            if sorted[0] - sorted[1] >= ambiguous_margin {
                let best_idx = ratios
                    .iter()
                    .enumerate()
                    .max_by(|(_, a), (_, b)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
                    .map(|(i, _)| i)
                    .unwrap_or(0);
                above = vec![best_idx];
            }
        }
        row_results.insert((row.question_order, row.sub_item_index), (ratios, above));
    }

    let mut grades = Vec::with_capacity(all_questions.len());
    let mut visuals = Vec::new();
    let mut obj_score = 0.0f64;
    let mut max_obj_score = 0.0f64;
    let mut any_review = false;

    for q in all_questions {
        if q.question_type == "open" {
            any_review = true;
            grades.push(OmrQuestionGrade {
                order: q.order,
                question_type: "open".to_string(),
                status: "open".to_string(),
                selected_indices: Vec::new(),
                tf_marks: Vec::new(),
                max_points: q.points,
                earned_points: 0.0,
                is_correct: false,
                needs_review: true,
                fill_ratios: Vec::new(),
            });
            continue;
        }

        max_obj_score += q.points;

        if q.question_type == "mc" {
            let (ratios, marked) = row_results
                .get(&(q.order, 0))
                .cloned()
                .unwrap_or_default();
            let expected_idx = q.expected.as_ref().and_then(|v| v.as_u64()).map(|n| n as usize);

            let (status, earned, is_corr, needs_rev) = if marked.is_empty() {
                ("blank", 0.0, false, true)
            } else if marked.len() == 1 {
                let ok = expected_idx.map(|e| marked[0] == e).unwrap_or(false);
                ("marked_single", if ok { q.points } else { 0.0 }, ok, false)
            } else {
                ("multiple_marked", 0.0, false, true)
            };

            if let Some(row_spec) = rows_by_key.get(&(q.order, 0)) {
                for (b_idx, b) in row_spec.bubbles.iter().enumerate() {
                    let is_marked = marked.contains(&b_idx);
                    let is_exp = expected_idx == Some(b_idx);
                    if is_marked || (!is_corr && is_exp) {
                        visuals.push(BubbleVisualMark {
                            cx: b.u * wf,
                            cy: b.v * hf,
                            r_px: b.r_u * wf,
                            marked: is_marked,
                            correct: is_corr && is_exp,
                            highlight_expected: !is_corr && is_exp,
                        });
                    }
                }
            }

            obj_score += earned;
            any_review = any_review || needs_rev;
            grades.push(OmrQuestionGrade {
                order: q.order,
                question_type: "mc".to_string(),
                status: status.to_string(),
                selected_indices: marked,
                tf_marks: Vec::new(),
                max_points: q.points,
                earned_points: round2(earned),
                is_correct: is_corr,
                needs_review: needs_rev,
                fill_ratios: ratios.into_iter().map(round4).collect(),
            });
            continue;
        }

        // Verdadeiro / Falso
        let exp_list = parse_tf_expected(q.expected.as_ref());
        let mut tf_marks = Vec::with_capacity(q.n_items);
        let mut flat_ratios = Vec::with_capacity(q.n_items * 2);
        let mut correct_items = 0usize;
        let mut has_blank = false;
        let mut has_multi = false;

        for sub in 0..q.n_items {
            let (ratios, marked) = row_results
                .get(&(q.order, sub))
                .cloned()
                .unwrap_or_default();
            for r in ratios {
                flat_ratios.push(round4(r));
            }
            let exp_val = exp_list.get(sub).map(String::as_str);

            let mark_str = if marked.is_empty() {
                has_blank = true;
                "blank"
            } else if marked.len() == 1 {
                if marked[0] == 0 { "T" } else { "F" }
            } else {
                has_multi = true;
                "multiple_marked"
            };
            tf_marks.push(mark_str.to_string());

            let item_ok = exp_val.map(|e| e == mark_str).unwrap_or(false);
            if item_ok {
                correct_items += 1;
            }

            if let Some(row_spec) = rows_by_key.get(&(q.order, sub)) {
                let exp_idx = match exp_val {
                    Some("T") => Some(0usize),
                    Some("F") => Some(1usize),
                    _ => None,
                };
                for (b_idx, b) in row_spec.bubbles.iter().enumerate() {
                    let is_marked = marked.contains(&b_idx);
                    let is_exp = exp_idx == Some(b_idx);
                    if is_marked || (!item_ok && is_exp) {
                        visuals.push(BubbleVisualMark {
                            cx: b.u * wf,
                            cy: b.v * hf,
                            r_px: b.r_u * wf,
                            marked: is_marked,
                            correct: item_ok,
                            highlight_expected: !item_ok && is_exp,
                        });
                    }
                }
            }
        }

        let status = if has_multi {
            "multiple_marked"
        } else if has_blank && correct_items == 0 {
            "blank"
        } else {
            "marked_single"
        };

        let earned = if tf_mode == "all_or_nothing" {
            if correct_items == q.n_items && !has_multi && !has_blank {
                q.points
            } else {
                0.0
            }
        } else {
            q.points * (correct_items as f64) / (q.n_items.max(1) as f64)
        };

        let is_corr = correct_items == q.n_items && !has_multi;
        let needs_rev = has_multi || has_blank;
        obj_score += earned;
        any_review = any_review || needs_rev;

        grades.push(OmrQuestionGrade {
            order: q.order,
            question_type: "tf".to_string(),
            status: status.to_string(),
            selected_indices: Vec::new(),
            tf_marks,
            max_points: q.points,
            earned_points: round2(earned),
            is_correct: is_corr,
            needs_review: needs_rev,
            fill_ratios: flat_ratios,
        });
    }

    (grades, round2(obj_score), round2(max_obj_score), any_review, visuals)
}

fn parse_tf_expected(val: Option<&serde_json::Value>) -> Vec<String> {
    let Some(serde_json::Value::Array(arr)) = val else {
        return Vec::new();
    };
    arr.iter()
        .map(|item| match item {
            serde_json::Value::Bool(b) => {
                if *b { "T".to_string() } else { "F".to_string() }
            }
            serde_json::Value::Number(n) => {
                if n.as_i64() == Some(1) { "T".to_string() } else { "F".to_string() }
            }
            serde_json::Value::String(s) => {
                let u = s.to_uppercase();
                if matches!(u.as_str(), "T" | "V" | "1" | "TRUE") {
                    "T".to_string()
                } else {
                    "F".to_string()
                }
            }
            _ => "F".to_string(),
        })
        .collect()
}
