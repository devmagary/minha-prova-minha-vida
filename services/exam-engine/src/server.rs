use std::sync::Arc;
use std::time::Instant;

use axum::extract::{DefaultBodyLimit, Multipart, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use omr_core_rs::grade_image;
use omr_core_rs::models::{AnswerKeyOverride, OmrGradeOptions, QuestionSpecOverride};
use serde::Deserialize;
use serde_json::json;

use crate::models::{AnswerSheetOnlyRequest, ExamCompileRequest, PreviewJsonResponse};
use crate::pdf::builder::{
    compile_answer_sheets_only_pdf, compile_exam_pdf, compile_single_variation_doc,
    render_doc_pages_png,
};
use crate::pdf::typst_world::FontLibrary;

#[derive(Clone)]
pub struct AppState {
    pub fonts: Arc<FontLibrary>,
    pub engine_secret: String,
    pub qr_hmac_secret: String,
}

impl AppState {
    pub fn from_env() -> Self {
        Self {
            fonts: FontLibrary::global(),
            engine_secret: std::env::var("EXAM_ENGINE_SECRET")
                .unwrap_or_default()
                .trim()
                .to_string(),
            qr_hmac_secret: std::env::var("QR_HMAC_SECRET")
                .unwrap_or_default()
                .trim()
                .to_string(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewQuery {
    #[serde(default = "default_preview_output")]
    pub output: String,
    #[serde(default = "default_max_pages")]
    pub max_pages: usize,
}

fn default_preview_output() -> String {
    "png".to_string()
}

fn default_max_pages() -> usize {
    6
}

fn verify_secret(state: &AppState, headers: &HeaderMap) -> Result<(), Response> {
    if state.engine_secret.is_empty() {
        return Ok(());
    }
    let provided = headers
        .get("x-engine-secret")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if provided != state.engine_secret {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "detail": "Invalid X-Engine-Secret" })),
        )
            .into_response());
    }
    Ok(())
}

fn err_response(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/pdf/compile", post(compile_pdf))
        .route("/v1/pdf/preview", post(preview_pdf))
        .route("/v1/pdf/answer-sheets", post(compile_answer_sheets))
        .route("/v1/omr/grade", post(grade_omr_endpoint))
        .layer(DefaultBodyLimit::max(30 * 1024 * 1024))
        .with_state(state)
}

async fn health() -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "service": "exam-engine"
    }))
}

async fn compile_pdf(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ExamCompileRequest>,
) -> Response {
    if let Err(resp) = verify_secret(&state, &headers) {
        return resp;
    }
    let fonts = state.fonts.clone();
    let t0 = Instant::now();
    let result = tokio::task::spawn_blocking(move || compile_exam_pdf(&req, fonts)).await;
    let elapsed_ms = t0.elapsed().as_millis() as u64;

    match result {
        Ok(Ok((pdf_bytes, page_count, _))) => {
            let mut resp = Response::new(axum::body::Body::from(pdf_bytes));
            let h = resp.headers_mut();
            h.insert("content-type", HeaderValue::from_static("application/pdf"));
            if let Ok(v) = HeaderValue::from_str(&page_count.to_string()) {
                h.insert("x-page-count", v);
            }
            if let Ok(v) = HeaderValue::from_str(&elapsed_ms.to_string()) {
                h.insert("x-compile-ms", v);
            }
            h.insert(
                "content-disposition",
                HeaderValue::from_static("inline; filename=\"prova.pdf\""),
            );
            resp
        }
        Ok(Err(msg)) => err_response(StatusCode::BAD_REQUEST, msg),
        Err(e) => err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Erro interno na compilação: {e}"),
        ),
    }
}

async fn preview_pdf(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PreviewQuery>,
    Json(mut req): Json<ExamCompileRequest>,
) -> Response {
    if let Err(resp) = verify_secret(&state, &headers) {
        return resp;
    }
    if req.variations.is_empty() {
        return err_response(StatusCode::UNPROCESSABLE_ENTITY, "variations vazio.");
    }
    req.variations.truncate(1);
    req.layout.duplex = false;

    let output = query.output;
    let max_pages = query.max_pages.clamp(1, 12);
    let fonts = state.fonts.clone();
    let t0 = Instant::now();

    let result = tokio::task::spawn_blocking(move || -> Result<(String, usize, Vec<u8>, Option<Vec<String>>), String> {
        let doc = compile_single_variation_doc(&req, 0, fonts)?;
        let page_count = doc.pages.len();
        if output == "pdf" {
            let pdf_bytes = typst_pdf::pdf(&doc, &typst_pdf::PdfOptions::default())
                .map_err(|_| "Falha ao exportar PDF preview".to_string())?;
            return Ok((output, page_count, pdf_bytes, None));
        }
        if output == "json" {
            let pngs = render_doc_pages_png(&doc, max_pages, 140.0 / 72.0)?;
            let pages_b64 = pngs
                .into_iter()
                .map(|p| format!("data:image/png;base64,{}", STANDARD.encode(p)))
                .collect();
            return Ok((output, page_count, Vec::new(), Some(pages_b64)));
        }
        let pngs = render_doc_pages_png(&doc, 1, 150.0 / 72.0)?;
        let first_png = pngs.into_iter().next().unwrap_or_default();
        Ok((output, page_count, first_png, None))
    })
    .await;

    let elapsed_ms = t0.elapsed().as_millis() as u64;

    match result {
        Ok(Ok((mode, page_count, raw_bytes, maybe_pages))) => {
            if mode == "pdf" {
                let mut resp = Response::new(axum::body::Body::from(raw_bytes));
                let h = resp.headers_mut();
                h.insert("content-type", HeaderValue::from_static("application/pdf"));
                if let Ok(v) = HeaderValue::from_str(&page_count.to_string()) {
                    h.insert("x-page-count", v);
                }
                if let Ok(v) = HeaderValue::from_str(&elapsed_ms.to_string()) {
                    h.insert("x-compile-ms", v);
                }
                return resp;
            }
            if mode == "json" {
                let pages = maybe_pages.unwrap_or_default();
                let payload = PreviewJsonResponse {
                    page_count,
                    rendered_pages: pages.len(),
                    compile_ms: elapsed_ms,
                    pages,
                };
                let mut resp = Json(payload).into_response();
                let h = resp.headers_mut();
                if let Ok(v) = HeaderValue::from_str(&page_count.to_string()) {
                    h.insert("x-page-count", v);
                }
                if let Ok(v) = HeaderValue::from_str(&elapsed_ms.to_string()) {
                    h.insert("x-compile-ms", v);
                }
                return resp;
            }
            let mut resp = Response::new(axum::body::Body::from(raw_bytes));
            let h = resp.headers_mut();
            h.insert("content-type", HeaderValue::from_static("image/png"));
            if let Ok(v) = HeaderValue::from_str(&page_count.to_string()) {
                h.insert("x-page-count", v);
            }
            if let Ok(v) = HeaderValue::from_str(&elapsed_ms.to_string()) {
                h.insert("x-compile-ms", v);
            }
            resp
        }
        Ok(Err(msg)) => err_response(StatusCode::BAD_REQUEST, msg),
        Err(e) => err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Erro interno no preview: {e}"),
        ),
    }
}

async fn compile_answer_sheets(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AnswerSheetOnlyRequest>,
) -> Response {
    if let Err(resp) = verify_secret(&state, &headers) {
        return resp;
    }
    let fonts = state.fonts.clone();
    let t0 = Instant::now();
    let result = tokio::task::spawn_blocking(move || compile_answer_sheets_only_pdf(&req, fonts)).await;
    let elapsed_ms = t0.elapsed().as_millis() as u64;

    match result {
        Ok(Ok((pdf_bytes, page_count, _))) => {
            let mut resp = Response::new(axum::body::Body::from(pdf_bytes));
            let h = resp.headers_mut();
            h.insert("content-type", HeaderValue::from_static("application/pdf"));
            if let Ok(v) = HeaderValue::from_str(&page_count.to_string()) {
                h.insert("x-page-count", v);
            }
            if let Ok(v) = HeaderValue::from_str(&elapsed_ms.to_string()) {
                h.insert("x-compile-ms", v);
            }
            h.insert(
                "content-disposition",
                HeaderValue::from_static("inline; filename=\"gabaritos.pdf\""),
            );
            resp
        }
        Ok(Err(msg)) => err_response(StatusCode::BAD_REQUEST, msg),
        Err(e) => err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Erro interno no cartão-resposta: {e}"),
        ),
    }
}

async fn grade_omr_endpoint(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Response {
    if let Err(resp) = verify_secret(&state, &headers) {
        return resp;
    }

    let mut image_bytes: Option<Vec<u8>> = None;
    let mut qr_hmac_secret: Option<String> = None;
    let mut tf_scoring_mode: Option<String> = None;
    let mut questions_spec_json: Option<String> = None;
    let mut answer_key_json: Option<String> = None;

    loop {
        match multipart.next_field().await {
            Ok(Some(field)) => {
                let name = field.name().unwrap_or("").to_string();
                match name.as_str() {
                    "file" => match field.bytes().await {
                        Ok(b) => image_bytes = Some(b.to_vec()),
                        Err(e) => {
                            return err_response(
                                StatusCode::BAD_REQUEST,
                                format!("Erro ao ler arquivo de imagem: {e}"),
                            )
                        }
                    },
                    "qrHmacSecret" => {
                        if let Ok(txt) = field.text().await {
                            qr_hmac_secret = Some(txt);
                        }
                    }
                    "tfScoringMode" => {
                        if let Ok(txt) = field.text().await {
                            tf_scoring_mode = Some(txt);
                        }
                    }
                    "questionsSpecJson" => {
                        if let Ok(txt) = field.text().await {
                            questions_spec_json = Some(txt);
                        }
                    }
                    "answerKeyJson" => {
                        if let Ok(txt) = field.text().await {
                            answer_key_json = Some(txt);
                        }
                    }
                    _ => {}
                }
            }
            Ok(None) => break,
            Err(e) => {
                return err_response(
                    StatusCode::BAD_REQUEST,
                    format!("Multipart inválido: {e}"),
                )
            }
        }
    }

    let Some(bytes) = image_bytes.filter(|b| !b.is_empty()) else {
        return err_response(StatusCode::BAD_REQUEST, "Arquivo de imagem vazio.");
    };

    let resolved_secret = match qr_hmac_secret {
        Some(s) if !s.trim().is_empty() => Some(s),
        _ if !state.qr_hmac_secret.is_empty() => Some(state.qr_hmac_secret.clone()),
        _ => None,
    };

    let questions_spec: Option<Vec<QuestionSpecOverride>> = match questions_spec_json {
        Some(raw) if !raw.trim().is_empty() => match serde_json::from_str(&raw) {
            Ok(v) => Some(v),
            Err(_) => return err_response(StatusCode::BAD_REQUEST, "questionsSpecJson invalido."),
        },
        _ => None,
    };

    let answer_key: Option<Vec<AnswerKeyOverride>> = match answer_key_json {
        Some(raw) if !raw.trim().is_empty() => match serde_json::from_str(&raw) {
            Ok(v) => Some(v),
            Err(_) => return err_response(StatusCode::BAD_REQUEST, "answerKeyJson invalido."),
        },
        _ => None,
    };

    let options = OmrGradeOptions {
        qr_hmac_secret: resolved_secret,
        tf_scoring_mode: tf_scoring_mode.filter(|s| !s.trim().is_empty()),
        questions_spec,
        answer_key,
    };

    match tokio::task::spawn_blocking(move || grade_image(&bytes, &options)).await {
        Ok(resp) => Json(resp).into_response(),
        Err(e) => err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Erro interno no OMR: {e}"),
        ),
    }
}
