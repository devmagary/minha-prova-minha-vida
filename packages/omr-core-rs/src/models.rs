use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StudentInfo {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OmrQuestionGrade {
    pub order: u32,
    #[serde(rename = "type")]
    pub question_type: String,
    pub status: String,
    #[serde(default)]
    pub selected_indices: Vec<usize>,
    #[serde(default)]
    pub tf_marks: Vec<String>,
    pub max_points: f64,
    pub earned_points: f64,
    pub is_correct: bool,
    pub needs_review: bool,
    #[serde(default)]
    pub fill_ratios: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OmrGradeResponse {
    pub success: bool,
    pub variation_code: Option<String>,
    pub job_code: Option<String>,
    pub qr_raw: Option<String>,
    pub qr_valid: bool,
    pub qr_reason: Option<String>,
    pub fiducials_found: bool,
    pub student: Option<StudentInfo>,
    pub objective_score: f64,
    pub max_objective_score: f64,
    pub needs_review: bool,
    pub questions: Vec<OmrQuestionGrade>,
    pub annotated_image_base64: Option<String>,
    pub warnings: Vec<String>,
}

impl OmrGradeResponse {
    pub fn failure(
        qr_raw: Option<String>,
        qr_valid: bool,
        qr_reason: Option<String>,
        fiducials_found: bool,
        warning: impl Into<String>,
    ) -> Self {
        Self {
            success: false,
            variation_code: None,
            job_code: None,
            qr_raw,
            qr_valid,
            qr_reason,
            fiducials_found,
            student: None,
            objective_score: 0.0,
            max_objective_score: 0.0,
            needs_review: true,
            questions: Vec::new(),
            annotated_image_base64: None,
            warnings: vec![warning.into()],
        }
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuestionSpecOverride {
    pub order: u32,
    #[serde(rename = "type")]
    pub question_type: String,
    #[serde(default = "default_one")]
    pub points: f64,
    #[serde(default)]
    pub n_items: usize,
}

fn default_one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerKeyOverride {
    pub order: u32,
    pub expected: serde_json::Value,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OmrGradeOptions {
    pub qr_hmac_secret: Option<String>,
    pub tf_scoring_mode: Option<String>,
    pub questions_spec: Option<Vec<QuestionSpecOverride>>,
    pub answer_key: Option<Vec<AnswerKeyOverride>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickDetectResult {
    pub qr_found: bool,
    pub qr_valid: bool,
    pub variation_code: Option<String>,
    pub fiducials_found: bool,
    pub qr_quad: Option<[[f32; 2]; 4]>,
    pub fiducial_quad: Option<[[f32; 2]; 4]>,
    pub ready_to_capture: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct CanonicalQuestion {
    pub order: u32,
    pub question_type: String,
    pub points: f64,
    pub n_items: usize,
    pub expected: Option<serde_json::Value>,
}

pub(crate) fn parse_qr_questions_and_meta(
    payload: &serde_json::Value,
    options: &OmrGradeOptions,
) -> (Option<String>, Option<StudentInfo>, String, Vec<CanonicalQuestion>) {
    let variation_code = payload
        .get("vc")
        .or_else(|| payload.get("variationCode"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let student = payload
        .get("st")
        .or_else(|| payload.get("student"))
        .and_then(|v| v.as_object())
        .map(|st| StudentInfo {
            id: value_to_string(st.get("id")),
            code: value_to_string(st.get("code")),
            name: value_to_string(st.get("name")),
        });

    let tfm_raw = options
        .tf_scoring_mode
        .as_deref()
        .or_else(|| payload.get("tfm").and_then(|v| v.as_str()))
        .or_else(|| payload.get("tfScoringMode").and_then(|v| v.as_str()))
        .unwrap_or("p");

    let tf_mode = if tfm_raw == "a" || tfm_raw == "all_or_nothing" {
        "all_or_nothing".to_string()
    } else {
        "proportional".to_string()
    };

    let mut spec_by_order: HashMap<u32, &QuestionSpecOverride> = HashMap::new();
    if let Some(specs) = &options.questions_spec {
        for s in specs {
            spec_by_order.insert(s.order, s);
        }
    }

    let mut key_by_order: HashMap<u32, &AnswerKeyOverride> = HashMap::new();
    if let Some(keys) = &options.answer_key {
        for k in keys {
            key_by_order.insert(k.order, k);
        }
    }

    let raw_qs = payload
        .get("q")
        .or_else(|| payload.get("questions"))
        .and_then(|v| v.as_array());

    let mut questions = Vec::new();
    if let Some(arr) = raw_qs {
        for (idx, q) in arr.iter().enumerate() {
            let order = q
                .get("o")
                .or_else(|| q.get("order"))
                .and_then(|v| v.as_u64())
                .unwrap_or((idx + 1) as u64) as u32;

            let qtype = q
                .get("t")
                .or_else(|| q.get("type"))
                .and_then(|v| v.as_str())
                .unwrap_or("mc")
                .to_string();

            let points = if let Some(pc) = q.get("pc").and_then(|v| v.as_f64()) {
                pc / 100.0
            } else {
                q.get("points").and_then(|v| v.as_f64()).unwrap_or(1.0)
            };

            let mut expected = q.get("k").or_else(|| q.get("expected")).cloned();
            if expected.is_none() {
                if let Some(ov) = key_by_order.get(&order) {
                    expected = Some(ov.expected.clone());
                }
            }

            let mut n_items = q
                .get("n")
                .or_else(|| q.get("nItems"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
            if n_items == 0 {
                if let Some(ov) = spec_by_order.get(&order) {
                    n_items = ov.n_items;
                }
            }

            if qtype == "tf" {
                if n_items == 0 {
                    if let Some(serde_json::Value::Array(exp_arr)) = &expected {
                        n_items = exp_arr.len();
                    }
                }
                n_items = n_items.clamp(1, 8);
                if n_items == 0 {
                    n_items = 2;
                }
            } else if qtype == "mc" {
                let min_n = expected
                    .as_ref()
                    .and_then(|v| v.as_u64())
                    .map(|k| (k as usize) + 1)
                    .unwrap_or(5);
                let resolved = if n_items == 0 { min_n.max(5) } else { n_items };
                n_items = resolved.clamp(2, 8);
            } else {
                n_items = 0;
            }

            questions.push(CanonicalQuestion {
                order,
                question_type: qtype,
                points,
                n_items,
                expected,
            });
        }
    }

    if questions.is_empty() {
        if let Some(specs) = &options.questions_spec {
            for s in specs {
                let default_n = if s.question_type == "mc" { 5 } else { 2 };
                questions.push(CanonicalQuestion {
                    order: s.order,
                    question_type: s.question_type.clone(),
                    points: s.points,
                    n_items: if s.n_items > 0 { s.n_items } else { default_n },
                    expected: key_by_order.get(&s.order).map(|k| k.expected.clone()),
                });
            }
        }
    }

    (variation_code, student, tf_mode, questions)
}

fn value_to_string(v: Option<&serde_json::Value>) -> String {
    match v {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}
