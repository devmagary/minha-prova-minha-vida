use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarginsCm {
    #[serde(default = "default_margin")]
    pub top: f64,
    #[serde(default = "default_margin")]
    pub right: f64,
    #[serde(default = "default_margin")]
    pub bottom: f64,
    #[serde(default = "default_margin")]
    pub left: f64,
}

fn default_margin() -> f64 {
    1.5
}

impl Default for MarginsCm {
    fn default() -> Self {
        Self {
            top: 1.5,
            right: 1.5,
            bottom: 1.5,
            left: 1.5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutConfig {
    #[serde(default = "default_preset")]
    pub preset: String,
    #[serde(default = "default_columns")]
    pub columns: u8,
    #[serde(default)]
    pub margins_cm: MarginsCm,
    #[serde(default = "default_column_gap")]
    pub column_gap_cm: f64,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_font_size")]
    pub font_size_pt: f64,
    #[serde(default = "default_line_height")]
    pub line_height: f64,
    #[serde(default)]
    pub compact_header: bool,
    #[serde(default = "default_paper_size")]
    pub paper_size: String,
    #[serde(default = "default_true")]
    pub duplex: bool,
    #[serde(default = "default_answer_pos")]
    pub answer_sheet_position: String,
    #[serde(default = "default_sheets_per_page")]
    pub answer_sheets_per_page: usize,
    #[serde(default = "default_language")]
    pub exam_language: String,
}

fn default_preset() -> String {
    "standard_2col".into()
}
fn default_columns() -> u8 {
    2
}
fn default_column_gap() -> f64 {
    0.6
}
fn default_font_family() -> String {
    "latin_modern".into()
}
fn default_font_size() -> f64 {
    10.0
}
fn default_line_height() -> f64 {
    1.3
}
fn default_paper_size() -> String {
    "a4".into()
}
fn default_true() -> bool {
    true
}
fn default_answer_pos() -> String {
    "last_page".into()
}
fn default_sheets_per_page() -> usize {
    2
}
fn default_language() -> String {
    "pt-BR".into()
}

impl Default for LayoutConfig {
    fn default() -> Self {
        Self {
            preset: default_preset(),
            columns: default_columns(),
            margins_cm: MarginsCm::default(),
            column_gap_cm: default_column_gap(),
            font_family: default_font_family(),
            font_size_pt: default_font_size(),
            line_height: default_line_height(),
            compact_header: false,
            paper_size: default_paper_size(),
            duplex: true,
            answer_sheet_position: default_answer_pos(),
            answer_sheets_per_page: default_sheets_per_page(),
            exam_language: default_language(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HeaderConfig {
    #[serde(default)]
    pub institution: String,
    #[serde(default)]
    pub department: String,
    #[serde(default)]
    pub course: String,
    #[serde(default)]
    pub discipline: String,
    #[serde(default)]
    pub professor: String,
    #[serde(default)]
    pub class_name: String,
    #[serde(default)]
    pub date_label: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub logo_base64: Option<String>,
    #[serde(default)]
    pub custom_header_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuestionOptionModel {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub doc: Option<Value>,
    #[serde(default)]
    pub is_correct: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariationQuestionModel {
    pub order: u32,
    #[serde(default)]
    pub question_id: String,
    #[serde(rename = "type")]
    pub question_type: String,
    #[serde(default = "default_one")]
    pub points: f64,
    #[serde(default)]
    pub stem_text: String,
    #[serde(default)]
    pub stem_doc: Option<Value>,
    #[serde(default)]
    pub options: Vec<QuestionOptionModel>,
    #[serde(default)]
    pub discursive_lines: usize,
    #[serde(default)]
    pub drawing_box_lines: usize,
}

fn default_one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StudentInfoModel {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariationInputModel {
    pub variation_index: usize,
    pub variation_code: String,
    #[serde(default)]
    pub qr_text: Option<String>,
    #[serde(default)]
    pub student: Option<StudentInfoModel>,
    #[serde(default)]
    pub questions: Vec<VariationQuestionModel>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamCompileRequest {
    #[serde(default = "default_exam_title")]
    pub exam_title: String,
    #[serde(default = "default_ten")]
    pub total_score: f64,
    #[serde(default = "default_proportional")]
    pub tf_scoring_mode: String,
    #[serde(default = "default_portal_url")]
    pub result_portal_url: String,
    #[serde(default)]
    pub header: HeaderConfig,
    #[serde(default)]
    pub layout: LayoutConfig,
    pub variations: Vec<VariationInputModel>,
    #[serde(default = "default_true")]
    pub page_numbering_per_variation: bool,
    #[serde(default = "default_watermark_none")]
    pub watermark_mode: String,
    #[serde(default)]
    pub watermark_label: Option<String>,
}

fn default_exam_title() -> String {
    "Avaliação".into()
}
fn default_ten() -> f64 {
    10.0
}
fn default_proportional() -> String {
    "proportional".into()
}
fn default_portal_url() -> String {
    "http://localhost:3000/resultado".into()
}
fn default_watermark_none() -> String {
    "none".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerSheetQuestionSpec {
    pub order: u32,
    #[serde(rename = "type")]
    pub question_type: String,
    #[serde(default = "default_one")]
    pub points: f64,
    #[serde(default = "default_five")]
    pub n_items: usize,
}

fn default_five() -> usize {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerSheetOnlyRequest {
    #[serde(default = "default_sheet_title")]
    pub exam_title: String,
    #[serde(default = "default_sheet_instructions")]
    pub instructions: String,
    #[serde(default = "default_ten")]
    pub total_score: f64,
    #[serde(default)]
    pub header: HeaderConfig,
    #[serde(default)]
    pub layout: LayoutConfig,
    #[serde(default)]
    pub questions_spec: Vec<AnswerSheetQuestionSpec>,
    pub variations: Vec<VariationInputModel>,
    #[serde(default = "default_watermark_none")]
    pub watermark_mode: String,
    #[serde(default)]
    pub watermark_label: Option<String>,
}

fn default_sheet_title() -> String {
    "Cartão-Resposta".into()
}
fn default_sheet_instructions() -> String {
    "Preencha completamente o círculo correspondente à alternativa escolhida com caneta azul ou preta.".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewJsonResponse {
    pub page_count: usize,
    pub rendered_pages: usize,
    pub compile_ms: u64,
    pub pages: Vec<String>,
}
