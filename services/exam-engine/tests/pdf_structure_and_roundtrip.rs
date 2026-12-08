use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use hmac::{Hmac, Mac};
use http_body_util::BodyExt;
use image::{DynamicImage, GrayImage, ImageFormat, Rgb, RgbImage};
use imageproc::geometric_transformations::{rotate_about_center, Interpolation};
use lopdf::{Document, Object};
use omr_core_rs::fiducials::detect_fiducial_quad;
use omr_core_rs::geometry::{compute_omr_layout, ObjectiveQuestionSpec};
use omr_core_rs::models::{OmrGradeOptions, OmrGradeResponse};
use omr_core_rs::qr::detect_qr_code;
use omr_core_rs::{grade_image, grade_image as omr_grade};
use serde_json::{json, Value};
use sha2::Sha256;
use tower::ServiceExt;

use exam_engine::models::{
    AnswerSheetOnlyRequest, AnswerSheetQuestionSpec, ExamCompileRequest, HeaderConfig,
    LayoutConfig, MarginsCm, PreviewJsonResponse, QuestionOptionModel, StudentInfoModel,
    VariationInputModel, VariationQuestionModel,
};
use exam_engine::pdf::builder::{
    compile_answer_sheets_only_pdf, compile_exam_pdf, render_doc_pages_png,
};
use exam_engine::pdf::omr_svg::normalize_omr_questions_from_variation;
use exam_engine::pdf::richtext::latex_to_typst_math;
use exam_engine::pdf::typst_world::FontLibrary;
use exam_engine::server::{build_router, AppState};

type HmacSha256 = Hmac<Sha256>;

fn sign_qr_payload(payload: &Value, secret: &str) -> String {
    let body_json = serde_json::to_string(payload).unwrap();
    let body_b64 = URL_SAFE_NO_PAD.encode(body_json.as_bytes());
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(body_b64.as_bytes());
    let sig_full = hex::encode(mac.finalize().into_bytes());
    let sig = &sig_full[..24];
    format!("MPMV1:{body_b64}.{sig}")
}

fn sample_questions() -> Vec<VariationQuestionModel> {
    vec![
        VariationQuestionModel {
            order: 1,
            question_id: "q1".into(),
            question_type: "mc".into(),
            points: 3.0,
            stem_text: r"Resolva a equação $2x + 6 = 14$ e encontre $\frac{x^2}{2}$:".into(),
            stem_doc: None,
            options: vec![
                QuestionOptionModel {
                    id: "a".into(),
                    text: r"$x = 4$ e $\frac{16}{2} = 8$".into(),
                    doc: None,
                    is_correct: true,
                },
                QuestionOptionModel {
                    id: "b".into(),
                    text: "$x = 3$".into(),
                    doc: None,
                    is_correct: false,
                },
                QuestionOptionModel {
                    id: "c".into(),
                    text: "$x = 5$".into(),
                    doc: None,
                    is_correct: false,
                },
                QuestionOptionModel {
                    id: "d".into(),
                    text: "$x = 7$".into(),
                    doc: None,
                    is_correct: false,
                },
                QuestionOptionModel {
                    id: "e".into(),
                    text: "$x = 10$".into(),
                    doc: None,
                    is_correct: false,
                },
            ],
            discursive_lines: 0,
            drawing_box_lines: 0,
        },
        VariationQuestionModel {
            order: 2,
            question_id: "q2".into(),
            question_type: "tf".into(),
            points: 4.0,
            stem_text: "Julgue os itens sobre geometria plana:".into(),
            stem_doc: None,
            options: vec![
                QuestionOptionModel {
                    id: "1".into(),
                    text: r"A soma dos ângulos internos de um triângulo é $180^\circ$.".into(),
                    doc: None,
                    is_correct: true,
                },
                QuestionOptionModel {
                    id: "2".into(),
                    text: "Todo retângulo é um quadrado.".into(),
                    doc: None,
                    is_correct: false,
                },
            ],
            discursive_lines: 0,
            drawing_box_lines: 0,
        },
        VariationQuestionModel {
            order: 3,
            question_id: "q3".into(),
            question_type: "open".into(),
            points: 3.0,
            stem_text: r"Demonstre o teorema de Pitágoras com $\sqrt{a^2 + b^2} = c$ e $\begin{pmatrix} a & b \\ c & d \end{pmatrix}$.".into(),
            stem_doc: None,
            options: Vec::new(),
            discursive_lines: 3,
            drawing_box_lines: 3,
        },
    ]
}

fn make_exam_request(
    preset: &str,
    duplex: bool,
    paper: &str,
    variations_count: usize,
) -> ExamCompileRequest {
    let margins = match preset {
        "standard_2col" => MarginsCm {
            top: 1.5,
            right: 1.5,
            bottom: 1.5,
            left: 1.5,
        },
        "standard_1col" => MarginsCm {
            top: 2.0,
            right: 2.0,
            bottom: 2.0,
            left: 2.0,
        },
        "economic" => MarginsCm {
            top: 1.0,
            right: 1.0,
            bottom: 1.0,
            left: 1.0,
        },
        "ultra_compact" => MarginsCm {
            top: 0.5,
            right: 0.5,
            bottom: 0.5,
            left: 0.5,
        },
        "accessibility" => MarginsCm {
            top: 1.5,
            right: 1.5,
            bottom: 1.5,
            left: 1.5,
        },
        _ => MarginsCm::default(),
    };
    let columns = if preset == "standard_1col" || preset == "accessibility" {
        1
    } else {
        2
    };
    let font_size_pt = if preset == "accessibility" {
        14.0
    } else if preset == "ultra_compact" {
        8.5
    } else {
        10.0
    };

    let layout = LayoutConfig {
        preset: preset.into(),
        columns,
        margins_cm: margins,
        font_size_pt,
        paper_size: paper.into(),
        duplex,
        compact_header: preset == "economic" || preset == "ultra_compact",
        ..LayoutConfig::default()
    };

    let variations = (0..variations_count)
        .map(|i| VariationInputModel {
            variation_index: i,
            variation_code: format!("2026001.{i}"),
            qr_text: Some(format!("MPMV1:test.{i}")),
            student: if i == 0 {
                Some(StudentInfoModel {
                    id: format!("s{i}"),
                    code: format!("2026{i:03}"),
                    name: format!("Aluno Teste {}", i + 1),
                })
            } else {
                None
            },
            questions: sample_questions(),
        })
        .collect();

    ExamCompileRequest {
        exam_title: "Avaliação de Matemática — Teste".into(),
        total_score: 10.0,
        tf_scoring_mode: "proportional".into(),
        result_portal_url: "http://localhost:3000/resultado".into(),
        header: HeaderConfig {
            institution: "CETEP".into(),
            discipline: "Matemática".into(),
            professor: "Thauan Silva".into(),
            instructions: "Resolva com atenção.".into(),
            ..HeaderConfig::default()
        },
        layout,
        variations,
        page_numbering_per_variation: true,
        watermark_mode: "none".into(),
        watermark_label: None,
    }
}

fn page_mediabox_pt(doc: &Document, page_id: lopdf::ObjectId) -> (f64, f64) {
    let dict = doc.get_object(page_id).unwrap().as_dict().unwrap();
    let arr = dict.get(b"MediaBox").unwrap().as_array().unwrap();
    let as_f64 = |o: &lopdf::Object| -> f64 {
        o.as_float()
            .map(|v| v as f64)
            .or_else(|_| o.as_i64().map(|v| v as f64))
            .unwrap()
    };
    let x0 = as_f64(&arr[0]);
    let y0 = as_f64(&arr[1]);
    let x1 = as_f64(&arr[2]);
    let y1 = as_f64(&arr[3]);
    (x1 - x0, y1 - y0)
}

#[test]
fn omr_vendor_matches_packages_omr_core_rs() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let vendor_src = manifest_dir.join("vendor").join("omr-core-rs").join("src");
    let canonical_src = manifest_dir
        .join("..")
        .join("..")
        .join("packages")
        .join("omr-core-rs")
        .join("src");

    assert!(canonical_src.exists(), "Canonical packages/omr-core-rs/src missing");
    let mut canonical_files: Vec<String> = fs::read_dir(&canonical_src)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|name| name.ends_with(".rs"))
        .collect();
    canonical_files.sort();
    assert!(!canonical_files.is_empty());

    let mut vendor_files: Vec<String> = fs::read_dir(&vendor_src)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|name| name.ends_with(".rs"))
        .collect();
    vendor_files.sort();
    assert_eq!(vendor_files, canonical_files, "Vendor src files diverged from packages/omr-core-rs/src");

    for fname in canonical_files {
        let a = fs::read(canonical_src.join(&fname)).unwrap();
        let b = fs::read(vendor_src.join(&fname)).unwrap();
        assert_eq!(a, b, "Drift detected in vendor/omr-core-rs/src/{fname}");
    }
}

#[test]
fn all_five_presets_and_four_paper_sizes_structural_lopdf() {
    let fonts = FontLibrary::global();
    for preset in [
        "standard_2col",
        "standard_1col",
        "economic",
        "ultra_compact",
        "accessibility",
    ] {
        let req = make_exam_request(preset, false, "a4", 1);
        let (pdf_bytes, pages, _docs) = compile_exam_pdf(&req, fonts.clone()).unwrap();
        assert!(pdf_bytes.starts_with(b"%PDF"), "Missing %PDF header for {preset}");
        assert!(pages >= 1);
        let doc = Document::load_mem(&pdf_bytes).unwrap();
        assert_eq!(doc.get_pages().len(), pages);
    }

    for (paper_id, exp_w, exp_h) in [
        ("a4", 595.28, 841.89),
        ("letter", 612.0, 792.0),
        ("legal", 612.0, 1008.0),
        ("a5", 419.53, 595.28),
    ] {
        let req = make_exam_request("ultra_compact", false, paper_id, 1);
        let (pdf_bytes, pages, _) = compile_exam_pdf(&req, fonts.clone()).unwrap();
        let doc = Document::load_mem(&pdf_bytes).unwrap();
        assert_eq!(doc.get_pages().len(), pages);
        let first_id = *doc.get_pages().values().next().unwrap();
        let (w, h) = page_mediabox_pt(&doc, first_id);
        assert!(
            (w - exp_w).abs() < 2.5 && (h - exp_h).abs() < 2.5,
            "Unexpected MediaBox for {paper_id}: ({w}, {h})"
        );
    }
}

#[test]
fn ultra_compact_05cm_margins_and_no_watermark_overlap_raster() {
    let fonts = FontLibrary::global();
    let mut req = make_exam_request("ultra_compact", false, "a4", 1);
    req.watermark_mode = "hourly_educational".into();
    req.watermark_label = Some("USO EDUCACIONAL GRATUITO · TESTE".into());

    let (_bytes, _pages, docs) = compile_exam_pdf(&req, fonts).unwrap();
    let scale = 2.0_f32; // 144 DPI
    let pngs = render_doc_pages_png(&docs[0], 1, scale).unwrap();
    let img = image::load_from_memory(&pngs[0]).unwrap().to_rgb8();
    let (w, h) = img.dimensions();

    // Verify 0.5 cm outer margin strip (~0.40 cm safe band at 144 DPI => ~22 px) is clean white outside watermark center
    // Note: Typst rotates background relative to whole page, so check top margin corner corners (~0.40cm) where only margin lives.
    let strip = ((0.40_f32 / 2.54) * (72.0 * scale)).floor() as u32;
    let mut non_white_corner = 0usize;
    let mut total_corner = 0usize;
    for y in 0..strip {
        for x in 0..strip {
            total_corner += 1;
            let p = img.get_pixel(x, y);
            if p[0] < 245 || p[1] < 245 || p[2] < 245 {
                non_white_corner += 1;
            }
        }
    }
    assert!(
        non_white_corner == 0 && total_corner > 200,
        "Top-left 0.40cm margin corner polluted: {non_white_corner}/{total_corner}"
    );

    // Bottom edge 0.40cm outside footer center should be crisp white
    let mut non_white_bottom_left = 0usize;
    for y in (h - strip)..h {
        for x in 0..strip {
            let p = img.get_pixel(x, y);
            if p[0] < 245 || p[1] < 245 || p[2] < 245 {
                non_white_bottom_left += 1;
            }
        }
    }
    assert_eq!(non_white_bottom_left, 0, "Bottom-left 0.40cm corner not clean");

    // Verify OMR card's white background protects fiducials & QR from watermark
    let gray: GrayImage = image::DynamicImage::ImageRgb8(img.clone()).to_luma8();
    let obj_qs = normalize_omr_questions_from_variation(&req.variations[0].questions);
    let spec = compute_omr_layout(&obj_qs);
    let (qr_raw, qr_quad) = detect_qr_code(&gray).expect("QR unreadable under watermark");
    assert_eq!(qr_raw, "MPMV1:test.0");
    let fid_quad = detect_fiducial_quad(&gray, &spec, Some(&qr_quad))
        .expect("Fiducials unreadable under watermark");

    // Sample midpoint inside OMR bubble area margins (clean white paper inside card = luma > 250, no watermark tint luma 224)
    let cx = (fid_quad[0][0] + fid_quad[1][0]) * 0.5;
    let cy_top_pad = fid_quad[0][1] + (fid_quad[2][1] - fid_quad[0][1]) * 0.08;
    let p_inside = img.get_pixel((cx as u32).min(w - 1), (cy_top_pad as u32).min(h - 1));
    assert!(
        p_inside[0] > 248 && p_inside[1] > 248 && p_inside[2] > 248,
        "Watermark bled inside OMR white card: {:?}",
        p_inside
    );
}

fn parse_hex_u16_string(hex_str: &str) -> String {
    let clean: String = hex_str.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    let mut u16s = Vec::new();
    for chunk in clean.as_bytes().chunks(4) {
        if chunk.len() == 4 {
            if let Ok(s) = std::str::from_utf8(chunk) {
                if let Ok(v) = u16::from_str_radix(s, 16) {
                    u16s.push(v);
                }
            }
        }
    }
    if u16s.is_empty() {
        return String::new();
    }
    String::from_utf16_lossy(&u16s)
}

fn extract_hex_tokens(line: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut start = None;
    for (i, b) in line.bytes().enumerate() {
        if b == b'<' {
            start = Some(i + 1);
        } else if b == b'>' {
            if let Some(s) = start.take() {
                tokens.push(&line[s..i]);
            }
        }
    }
    tokens
}

fn parse_tounicode_cmap(cmap_bytes: &[u8]) -> HashMap<u16, String> {
    let mut map = HashMap::new();
    let text = String::from_utf8_lossy(cmap_bytes);
    let mut mode = 0u8; // 1 = bfchar, 2 = bfrange
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.ends_with("beginbfchar") {
            mode = 1;
            continue;
        } else if line.ends_with("beginbfrange") {
            mode = 2;
            continue;
        } else if line == "endbfchar" || line == "endbfrange" {
            mode = 0;
            continue;
        }
        if mode == 1 {
            let toks = extract_hex_tokens(line);
            if toks.len() >= 2 {
                if let Ok(src) = u16::from_str_radix(toks[0].trim(), 16) {
                    map.insert(src, parse_hex_u16_string(toks[1]));
                }
            }
        } else if mode == 2 {
            let toks = extract_hex_tokens(line);
            if toks.len() >= 3 {
                if let (Ok(s0), Ok(s1)) = (
                    u16::from_str_radix(toks[0].trim(), 16),
                    u16::from_str_radix(toks[1].trim(), 16),
                ) {
                    if line.contains('[') {
                        for (idx, dst_hex) in toks[2..].iter().enumerate() {
                            let code = s0.saturating_add(idx as u16);
                            if code <= s1 {
                                map.insert(code, parse_hex_u16_string(dst_hex));
                            }
                        }
                    } else if let Ok(mut d0) = u32::from_str_radix(toks[2].trim(), 16) {
                        for code in s0..=s1 {
                            if let Some(ch) = char::from_u32(d0) {
                                map.insert(code, ch.to_string());
                            }
                            d0 += 1;
                        }
                    }
                }
            }
        }
    }
    map
}

fn decode_pdf_string_with_cmap(bytes: &[u8], cmap: &HashMap<u16, String>) -> String {
    if cmap.is_empty() {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut out = String::new();
    if bytes.len() >= 2 && bytes.len() % 2 == 0 {
        for pair in bytes.chunks(2) {
            let code = u16::from_be_bytes([pair[0], pair[1]]);
            if let Some(s) = cmap.get(&code) {
                out.push_str(s);
            } else if let Some(s1) = cmap.get(&(pair[0] as u16)) {
                out.push_str(s1);
                if let Some(s2) = cmap.get(&(pair[1] as u16)) {
                    out.push_str(s2);
                }
            }
        }
    } else {
        for &b in bytes {
            if let Some(s) = cmap.get(&(b as u16)) {
                out.push_str(s);
            }
        }
    }
    out
}

fn extract_page_text_lopdf(doc: &Document, page_num: u32) -> String {
    let pages = doc.get_pages();
    let Some(&pid) = pages.get(&page_num) else {
        return String::new();
    };

    let mut font_cmaps: HashMap<Vec<u8>, HashMap<u16, String>> = HashMap::new();
    if let Ok(fonts) = doc.get_page_fonts(pid) {
        for (fname, fdict) in fonts {
            if let Ok(tu_ref) = fdict.get(b"ToUnicode").and_then(|o| o.as_reference()) {
                if let Ok(Object::Stream(stream)) = doc.get_object(tu_ref) {
                    if let Ok(plain) = stream.get_plain_content() {
                        font_cmaps.insert(fname, parse_tounicode_cmap(&plain));
                    } else {
                        font_cmaps.insert(fname, parse_tounicode_cmap(&stream.content));
                    }
                }
            }
        }
    }

    let Ok(raw_content) = doc.get_page_content(pid) else {
        return String::new();
    };
    let Ok(content) = lopdf::content::Content::decode(&raw_content) else {
        return String::new();
    };

    let mut out = String::new();
    let mut cur_font: Vec<u8> = Vec::new();
    for op in content.operations {
        match op.operator.as_str() {
            "Tf" => {
                if let Some(Object::Name(n)) = op.operands.first() {
                    cur_font = n.clone();
                }
            }
            "Tj" => {
                let cmap = font_cmaps.get(&cur_font).cloned().unwrap_or_default();
                if let Some(Object::String(bytes, _)) = op.operands.first() {
                    out.push_str(&decode_pdf_string_with_cmap(bytes, &cmap));
                }
            }
            "TJ" => {
                let cmap = font_cmaps.get(&cur_font).cloned().unwrap_or_default();
                if let Some(Object::Array(items)) = op.operands.first() {
                    for item in items {
                        if let Object::String(bytes, _) = item {
                            out.push_str(&decode_pdf_string_with_cmap(bytes, &cmap));
                        }
                    }
                    out.push(' ');
                }
            }
            "T*" | "Td" | "TD" => out.push(' '),
            _ => {}
        }
    }
    out
}

#[test]
fn per_variation_numbering_header_latex_and_duplex_blank_verso() {
    let fonts = FontLibrary::global();
    let typst_mat = latex_to_typst_math(r"\begin{pmatrix} a & b \\ c & d \end{pmatrix}");
    assert!(typst_mat.contains("mat(delim: \"(\""));

    let mut req = make_exam_request("standard_2col", true, "a4", 2);
    req.page_numbering_per_variation = true;
    req.variations[0].student = Some(StudentInfoModel {
        id: "st-nominal".into(),
        code: "202630860139".into(),
        name: "ANDRESSA CARDOSO SERRA".into(),
    });
    req.variations[1].student = Some(StudentInfoModel {
        id: "st-2".into(),
        code: "202630860140".into(),
        name: "CARLOS EDUARDO LIMA".into(),
    });

    let (pdf_bytes, pages, _) = compile_exam_pdf(&req, fonts).unwrap();
    let doc = Document::load_mem(&pdf_bytes).unwrap();
    assert_eq!(pages, 4);
    assert_eq!(doc.get_pages().len(), 4);

    let p1 = extract_page_text_lopdf(&doc, 1);
    let p3 = extract_page_text_lopdf(&doc, 3);

    assert!(p1.contains("ANDRESSA CARDOSO SERRA"), "p1 text missing student 1: {p1}");
    assert!(p1.contains("202630860139"), "p1 text missing enrollment: {p1}");
    assert!(p1.contains("Q.1") && p1.contains("Q.2") && p1.contains("Q.3"), "p1 missing Q labels: {p1}");
    assert!(p1.contains("Página 1 de 1"), "p1 missing isolated page numbering: {p1}");

    assert!(p3.contains("CARLOS EDUARDO LIMA"), "p3 text missing student 2: {p3}");
    assert!(p3.contains("Página 1 de 1"), "p3 missing restarted page numbering: {p3}");

    // Pages 2 and 4 must be genuinely empty duplex versos
    let pages_map = doc.get_pages();
    for blank_page_num in [2u32, 4u32] {
        let blank_txt = extract_page_text_lopdf(&doc, blank_page_num);
        assert!(
            blank_txt.trim().is_empty(),
            "Duplex verso {blank_page_num} had text: {blank_txt}"
        );
        let pid = *pages_map.get(&blank_page_num).unwrap();
        let content_bytes = doc.get_page_content(pid).unwrap_or_default();
        assert!(
            String::from_utf8_lossy(&content_bytes).trim().is_empty(),
            "Duplex verso {blank_page_num} should have empty content stream"
        );
    }
}

#[test]
fn answer_sheets_only_1_2_4_per_page_with_custom_header() {
    let fonts = FontLibrary::global();
    let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    for (per_page, expected_pages) in [(1usize, 4usize), (2usize, 2usize), (4usize, 1usize)] {
        let as_req = AnswerSheetOnlyRequest {
            exam_title: "Só Gabarito Ultra-Compacto".into(),
            instructions: "Marque com caneta esferográfica.".into(),
            total_score: 10.0,
            header: HeaderConfig {
                custom_header_base64: Some(tiny_png.into()),
                ..HeaderConfig::default()
            },
            layout: LayoutConfig {
                preset: "ultra_compact".into(),
                margins_cm: MarginsCm {
                    top: 0.5,
                    right: 0.5,
                    bottom: 0.5,
                    left: 0.5,
                },
                answer_sheets_per_page: per_page,
                ..LayoutConfig::default()
            },
            questions_spec: vec![
                AnswerSheetQuestionSpec {
                    order: 1,
                    question_type: "mc".into(),
                    points: 5.0,
                    n_items: 5,
                },
                AnswerSheetQuestionSpec {
                    order: 2,
                    question_type: "tf".into(),
                    points: 5.0,
                    n_items: 3,
                },
            ],
            variations: (0..4)
                .map(|i| VariationInputModel {
                    variation_index: i,
                    variation_code: format!("SGUC.{i}"),
                    qr_text: Some(format!("MPMV1:sg.{i}")),
                    student: None,
                    questions: Vec::new(),
                })
                .collect(),
            watermark_mode: "none".into(),
            watermark_label: None,
        };
        let (pdf_bytes, pages, _) = compile_answer_sheets_only_pdf(&as_req, fonts.clone()).unwrap();
        assert_eq!(pages, expected_pages, "Unexpected page count for {per_page}/page");
        let doc = Document::load_mem(&pdf_bytes).unwrap();
        assert_eq!(doc.get_pages().len(), expected_pages);
    }
}

fn draw_filled_circle(img: &mut RgbImage, cx: f32, cy: f32, r: f32, color: Rgb<u8>) {
    let (w, h) = img.dimensions();
    let r2 = r * r;
    let x0 = ((cx - r).floor().max(0.0)) as u32;
    let x1 = ((cx + r).ceil().min((w - 1) as f32)) as u32;
    let y0 = ((cy - r).floor().max(0.0)) as u32;
    let y1 = ((cy + r).ceil().min((h - 1) as f32)) as u32;
    for y in y0..=y1 {
        for x in x0..=x1 {
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            if dx * dx + dy * dy <= r2 {
                img.put_pixel(x, y, color);
            }
        }
    }
}

fn bilinear_point(quad: &[[f32; 2]; 4], u: f32, v: f32) -> (f32, f32) {
    // detect_fiducial_quad returns clockwise order: [TL, TR, BR, BL]
    let [tl, tr, br, bl] = *quad;
    let x = (1.0 - u) * (1.0 - v) * tl[0]
        + u * (1.0 - v) * tr[0]
        + (1.0 - u) * v * bl[0]
        + u * v * br[0];
    let y = (1.0 - u) * (1.0 - v) * tl[1]
        + u * (1.0 - v) * tr[1]
        + (1.0 - u) * v * bl[1]
        + u * v * br[1];
    (x, y)
}

#[test]
fn roundtrip_rust_pdf_to_omr_under_rotation_shadow_and_noise() {
    let fonts = FontLibrary::global();
    let secret = "secret-roundtrip-v22";
    let payload = json!({
        "v": 1,
        "vc": "2026901.0",
        "jc": "ROUNDTRIP-V22",
        "tfm": "p",
        "st": { "id": "stu-rt", "code": "2026999", "name": "Marina Costa" },
        "q": [
            { "o": 1, "t": "mc", "pc": 400, "n": 5, "k": 2 },
            { "o": 2, "t": "mc", "pc": 300, "n": 5, "k": 0 },
            { "o": 3, "t": "tf", "pc": 300, "n": 2, "k": [true, false] }
        ]
    });
    let qr_text = sign_qr_payload(&payload, secret);

    let mut req = make_exam_request("ultra_compact", false, "a4", 1);
    req.variations[0].variation_code = "2026901.0".into();
    req.variations[0].qr_text = Some(qr_text);
    req.variations[0].student = Some(StudentInfoModel {
        id: "stu-rt".into(),
        code: "2026999".into(),
        name: "Marina Costa".into(),
    });
    req.variations[0].questions = vec![
        VariationQuestionModel {
            order: 1,
            question_id: "q1".into(),
            question_type: "mc".into(),
            points: 4.0,
            stem_text: "Questão 1 teste".into(),
            stem_doc: None,
            options: (0..5)
                .map(|i| QuestionOptionModel {
                    id: format!("o{i}"),
                    text: format!("Opção {i}"),
                    doc: None,
                    is_correct: i == 2,
                })
                .collect(),
            discursive_lines: 0,
            drawing_box_lines: 0,
        },
        VariationQuestionModel {
            order: 2,
            question_id: "q2".into(),
            question_type: "mc".into(),
            points: 3.0,
            stem_text: "Questão 2 teste".into(),
            stem_doc: None,
            options: (0..5)
                .map(|i| QuestionOptionModel {
                    id: format!("o{i}"),
                    text: format!("Opção {i}"),
                    doc: None,
                    is_correct: i == 0,
                })
                .collect(),
            discursive_lines: 0,
            drawing_box_lines: 0,
        },
        VariationQuestionModel {
            order: 3,
            question_id: "q3".into(),
            question_type: "tf".into(),
            points: 3.0,
            stem_text: "Questão 3 V/F".into(),
            stem_doc: None,
            options: vec![
                QuestionOptionModel {
                    id: "t1".into(),
                    text: "Item a".into(),
                    doc: None,
                    is_correct: true,
                },
                QuestionOptionModel {
                    id: "t2".into(),
                    text: "Item b".into(),
                    doc: None,
                    is_correct: false,
                },
            ],
            discursive_lines: 0,
            drawing_box_lines: 0,
        },
    ];

    let (_, _, docs) = compile_exam_pdf(&req, fonts).unwrap();
    let scale = 3.0_f32;
    let pngs = render_doc_pages_png(&docs[0], 1, scale).unwrap();
    let mut rgb = image::load_from_memory(&pngs[0]).unwrap().to_rgb8();
    let gray = DynamicImage::ImageRgb8(rgb.clone()).to_luma8();

    let obj_specs = vec![
        ObjectiveQuestionSpec { order: 1, question_type: "mc".into(), n_items: 5 },
        ObjectiveQuestionSpec { order: 2, question_type: "mc".into(), n_items: 5 },
        ObjectiveQuestionSpec { order: 3, question_type: "tf".into(), n_items: 2 },
    ];
    let spec = compute_omr_layout(&obj_specs);
    let (_qr, qr_quad) = detect_qr_code(&gray).expect("Clean PDF QR missing");
    let fid_quad = detect_fiducial_quad(&gray, &spec, Some(&qr_quad)).expect("Clean PDF fiducials missing");

    let span_px_w = fid_quad[1][0] - fid_quad[0][0];
    let blue_pen = Rgb([20u8, 35u8, 125u8]);
    let black_pen = Rgb([18u8, 18u8, 22u8]);

    // Q1 -> mark index 2 ('c', correct), Q2 -> mark index 1 ('b', wrong), Q3 -> V ('0') & F ('1') (both correct)
    for (row_idx, bubble_idx, pen) in [
        (0usize, 2usize, black_pen),
        (1usize, 1usize, blue_pen),
        (2usize, 0usize, black_pen),
        (3usize, 1usize, blue_pen),
    ] {
        let b = &spec.rows[row_idx].bubbles[bubble_idx];
        let (bx, by) = bilinear_point(&fid_quad, b.u, b.v);
        let br = (b.r_u * span_px_w * 0.85).max(3.5);
        draw_filled_circle(&mut rgb, bx, by, br, pen);
    }

    // Apply realistic diagonal shadow + rotation (+4.2 deg) + JPEG compression
    let (rw, rh) = rgb.dimensions();
    for y in 0..rh {
        let fy = y as f32 / rh as f32;
        for x in 0..rw {
            let fx = x as f32 / rw as f32;
            let shade = 0.72 + 0.28 * (1.0 - 0.65 * fx - 0.35 * fy);
            let p = rgb.get_pixel_mut(x, y);
            p[0] = ((p[0] as f32) * shade).clamp(0.0, 255.0) as u8;
            p[1] = ((p[1] as f32) * shade).clamp(0.0, 255.0) as u8;
            p[2] = ((p[2] as f32) * shade).clamp(0.0, 255.0) as u8;
        }
    }
    let rotated = rotate_about_center(
        &rgb,
        4.2_f32.to_radians(),
        Interpolation::Bilinear,
        imageproc::geometric_transformations::Border::Constant(Rgb([215, 215, 215])),
    );
    let mut jpeg_buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(rotated)
        .write_to(&mut jpeg_buf, ImageFormat::Jpeg)
        .unwrap();
    let jpeg_bytes = jpeg_buf.into_inner();

    let omr_resp = grade_image(
        &jpeg_bytes,
        &OmrGradeOptions {
            qr_hmac_secret: Some(secret.into()),
            tf_scoring_mode: Some("proportional".into()),
            questions_spec: None,
            answer_key: None,
        },
    );

    assert!(omr_resp.success, "Roundtrip OMR failed: {:?}", omr_resp.warnings);
    assert!(omr_resp.qr_valid, "Roundtrip QR invalid: {:?}", omr_resp.qr_reason);
    assert!(omr_resp.fiducials_found, "Roundtrip fiducials not found");
    assert_eq!(omr_resp.variation_code.as_deref(), Some("2026901.0"));
    assert_eq!(omr_resp.questions.len(), 3);
    assert_eq!(omr_resp.questions[0].selected_indices, vec![2]);
    assert!(omr_resp.questions[0].is_correct);
    assert_eq!(omr_resp.questions[1].selected_indices, vec![1]);
    assert!(!omr_resp.questions[1].is_correct);
    assert_eq!(omr_resp.questions[2].tf_marks, vec!["T", "F"]);
    assert!((omr_resp.objective_score - 7.0).abs() < 0.01);

    let crop_b64 = omr_resp.annotated_image_base64.expect("Missing annotated crop");
    let crop_bytes = STANDARD.decode(crop_b64).unwrap();
    assert!(crop_bytes.len() <= 350 * 1024, "Crop > 350 KB: {}", crop_bytes.len());
}

#[tokio::test]
async fn http_api_contract_parity() {
    let state = AppState {
        fonts: FontLibrary::global(),
        engine_secret: "test-secret".into(),
        qr_hmac_secret: "fixture-secret-v1".into(),
    };
    let app = build_router(state);

    // 1. GET /health
    let res = app
        .clone()
        .oneshot(Request::builder().uri("/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = res.into_body().collect().await.unwrap().to_bytes();
    let j: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(j["status"], "ok");
    assert_eq!(j["service"], "exam-engine");

    // 2. Auth enforcement 401 on wrong secret
    let compile_req = make_exam_request("ultra_compact", false, "a4", 1);
    let req_bytes = serde_json::to_vec(&compile_req).unwrap();
    let res_unauth = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/pdf/compile")
                .header("content-type", "application/json")
                .header("x-engine-secret", "wrong")
                .body(Body::from(req_bytes.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_unauth.status(), StatusCode::UNAUTHORIZED);

    // 3. POST /v1/pdf/compile
    let res_compile = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/pdf/compile")
                .header("content-type", "application/json")
                .header("x-engine-secret", "test-secret")
                .body(Body::from(req_bytes.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_compile.status(), StatusCode::OK);
    assert_eq!(res_compile.headers()["content-type"], "application/pdf");
    assert!(res_compile.headers().contains_key("x-page-count"));
    assert!(res_compile.headers().contains_key("x-compile-ms"));
    let pdf_bytes = res_compile.into_body().collect().await.unwrap().to_bytes();
    assert!(pdf_bytes.starts_with(b"%PDF"));

    // 4. POST /v1/pdf/preview?output=png and ?output=json
    let res_png = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/pdf/preview?output=png")
                .header("content-type", "application/json")
                .header("x-engine-secret", "test-secret")
                .body(Body::from(req_bytes.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_png.status(), StatusCode::OK);
    assert_eq!(res_png.headers()["content-type"], "image/png");
    let png_bytes = res_png.into_body().collect().await.unwrap().to_bytes();
    assert!(png_bytes.starts_with(b"\x89PNG"));

    let res_json = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/pdf/preview?output=json&maxPages=4")
                .header("content-type", "application/json")
                .header("x-engine-secret", "test-secret")
                .body(Body::from(req_bytes))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_json.status(), StatusCode::OK);
    let pj_bytes = res_json.into_body().collect().await.unwrap().to_bytes();
    let pj: PreviewJsonResponse = serde_json::from_slice(&pj_bytes).unwrap();
    assert!(pj.page_count >= 1);
    assert!(!pj.pages.is_empty());
    assert!(pj.pages[0].starts_with("data:image/png;base64,"));

    // 5. POST /v1/pdf/answer-sheets
    let as_req = AnswerSheetOnlyRequest {
        exam_title: "Simulado HTTP".into(),
        instructions: "Marque com caneta.".into(),
        total_score: 10.0,
        header: HeaderConfig::default(),
        layout: LayoutConfig {
            preset: "economic".into(),
            answer_sheets_per_page: 4,
            ..LayoutConfig::default()
        },
        questions_spec: vec![
            AnswerSheetQuestionSpec { order: 1, question_type: "mc".into(), points: 5.0, n_items: 5 },
            AnswerSheetQuestionSpec { order: 2, question_type: "tf".into(), points: 5.0, n_items: 3 },
        ],
        variations: (0..4)
            .map(|i| VariationInputModel {
                variation_index: i,
                variation_code: format!("AS.{i}"),
                qr_text: Some(format!("MPMV1:as.{i}")),
                student: None,
                questions: Vec::new(),
            })
            .collect(),
        watermark_mode: "none".into(),
        watermark_label: None,
    };
    let res_as = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/pdf/answer-sheets")
                .header("content-type", "application/json")
                .header("x-engine-secret", "test-secret")
                .body(Body::from(serde_json::to_vec(&as_req).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_as.status(), StatusCode::OK);
    assert_eq!(res_as.headers()["x-page-count"], "1");

    // 6. POST /v1/omr/grade with real fixture v1_rotated_4deg_persp.jpg
    let fixture_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("packages")
        .join("omr-core-rs")
        .join("tests")
        .join("fixtures")
        .join("v1_rotated_4deg_persp.jpg");
    let jpg_bytes = fs::read(fixture_path).unwrap();
    let boundary = "----MPMVBOUNDARY123";
    let mut mp_body: Vec<u8> = Vec::new();
    mp_body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"qrHmacSecret\"\r\n\r\nfixture-secret-v1\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"sheet.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n"
        )
        .as_bytes(),
    );
    mp_body.extend_from_slice(&jpg_bytes);
    mp_body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let res_omr = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/v1/omr/grade")
                .header("x-engine-secret", "test-secret")
                .header(
                    "content-type",
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(mp_body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_omr.status(), StatusCode::OK);
    let omr_bytes = res_omr.into_body().collect().await.unwrap().to_bytes();
    let omr_parsed: OmrGradeResponse = serde_json::from_slice(&omr_bytes).unwrap();
    assert!(omr_parsed.success, "HTTP /v1/omr/grade failed: {:?}", omr_parsed.warnings);
    assert!(omr_parsed.qr_valid);
    assert!(omr_parsed.fiducials_found);
    // Double check direct call consistency
    let direct = omr_grade(
        &jpg_bytes,
        &OmrGradeOptions {
            qr_hmac_secret: Some("fixture-secret-v1".into()),
            ..OmrGradeOptions::default()
        },
    );
    assert_eq!(omr_parsed.objective_score, direct.objective_score);
}

fn sign_mpmv2_body(body: &str, secret: &str) -> String {
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(body.as_bytes());
    let sig_full = hex::encode(mac.finalize().into_bytes());
    format!("MPMV2:{body}.{}", &sig_full[..24])
}

#[test]
fn roundtrip_40_question_so_gabarito_and_full_exam_real_world() {
    let fonts = FontLibrary::global();
    let secret = "secret-40q-world-2026";
    let blue_pen = Rgb([22u8, 42u8, 138u8]);

    // === Parte A: So Gabarito de 40 questoes MC (2 cartoes/folha em A4 Ultra-Compacto) ===
    let sg_keys: Vec<usize> = (0..40).map(|i| i % 5).collect();
    let q_stream_sg: String = sg_keys.iter().map(|k| char::from(b'0' + (*k as u8))).collect();
    let body_sg0 = format!("SG-40REAL;0;;p;5;25|{q_stream_sg}");
    let body_sg1 = format!("SG-40REAL;1;;p;5;25|{q_stream_sg}");
    let qr_sg0 = sign_mpmv2_body(&body_sg0, secret);
    let qr_sg1 = sign_mpmv2_body(&body_sg1, secret);
    assert!(qr_sg0.starts_with("MPMV2:"));
    assert!(qr_sg0.len() < 130, "QR MPMV2 de 40 MC muito grande: {}", qr_sg0.len());

    let sg_req = AnswerSheetOnlyRequest {
        exam_title: "Simulado Real 40 Questões".into(),
        instructions: "Marque com caneta azul ou preta.".into(),
        total_score: 10.0,
        header: HeaderConfig::default(),
        layout: LayoutConfig {
            preset: "ultra_compact".into(),
            paper_size: "a4".into(),
            margins_cm: MarginsCm { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
            answer_sheets_per_page: 2,
            ..LayoutConfig::default()
        },
        questions_spec: (1..=40)
            .map(|o| AnswerSheetQuestionSpec {
                order: o,
                question_type: "mc".into(),
                points: 0.25,
                n_items: 5,
            })
            .collect(),
        variations: vec![
            VariationInputModel {
                variation_index: 0,
                variation_code: "SG-40REAL.0".into(),
                qr_text: Some(qr_sg0),
                student: None,
                questions: Vec::new(),
            },
            VariationInputModel {
                variation_index: 1,
                variation_code: "SG-40REAL.1".into(),
                qr_text: Some(qr_sg1),
                student: None,
                questions: Vec::new(),
            },
        ],
        watermark_mode: "none".into(),
        watermark_label: None,
    };

    let (sg_pdf_bytes, sg_pages, sg_doc) =
        compile_answer_sheets_only_pdf(&sg_req, fonts.clone()).unwrap();
    let sg_lopdf = Document::load_mem(&sg_pdf_bytes).unwrap();
    assert_eq!(sg_pages, 1, "2 cartoes de 40 questoes devem caber em 1 folha A4");
    assert_eq!(sg_lopdf.get_pages().len(), 1);

    let sg_pngs = render_doc_pages_png(&sg_doc, 1, 2.5).unwrap();
    let full_page_rgb = image::load_from_memory(&sg_pngs[0]).unwrap().to_rgb8();
    // Recorta apenas o cartao superior (primeira metade da pagina)
    let crop_h = full_page_rgb.height() / 2 + 20;
    let mut card_rgb = image::imageops::crop_imm(&full_page_rgb, 0, 0, full_page_rgb.width(), crop_h).to_image();
    let card_gray = DynamicImage::ImageRgb8(card_rgb.clone()).to_luma8();

    let sg_obj_specs: Vec<ObjectiveQuestionSpec> = (1..=40)
        .map(|o| ObjectiveQuestionSpec {
            order: o,
            question_type: "mc".into(),
            n_items: 5,
        })
        .collect();
    let sg_spec = compute_omr_layout(&sg_obj_specs);
    let (_qr, sg_qr_quad) = detect_qr_code(&card_gray).expect("QR MPMV2 do So Gabarito 40Q nao encontrado");
    let sg_fid_quad = detect_fiducial_quad(&card_gray, &sg_spec, Some(&sg_qr_quad))
        .expect("Fiduciais do So Gabarito 40Q nao encontrados");
    let span_px_w = sg_fid_quad[1][0] - sg_fid_quad[0][0];

    // Q1..Q28: marcacao cheia; Q29..Q35: traco parcial de caneta azul; Q36..Q38: em branco; Q39..Q40: dupla marcacao
    let mut expected_choices: Vec<Vec<usize>> = Vec::with_capacity(40);
    let mut expected_score = 0.0_f64;
    for q_idx in 0..40usize {
        let row = &sg_spec.rows[q_idx];
        let key_idx = sg_keys[q_idx];
        if q_idx < 28 {
            let mark = if q_idx % 2 == 0 { key_idx } else { (key_idx + 1) % 5 };
            if mark == key_idx {
                expected_score += 0.25;
            }
            let b = &row.bubbles[mark];
            let (bx, by) = bilinear_point(&sg_fid_quad, b.u, b.v);
            let br = (b.r_u * span_px_w * 0.85).max(3.0);
            draw_filled_circle(&mut card_rgb, bx, by, br, blue_pen);
            expected_choices.push(vec![mark]);
        } else if q_idx < 35 {
            // Traco parcial realista com caneta azul (2 sub-circulos deslocados cobrindo ~70%)
            let mark = key_idx;
            expected_score += 0.25;
            let b = &row.bubbles[mark];
            let (bx, by) = bilinear_point(&sg_fid_quad, b.u, b.v);
            let br = (b.r_u * span_px_w * 0.62).max(2.5);
            draw_filled_circle(&mut card_rgb, bx - br * 0.22, by, br, blue_pen);
            draw_filled_circle(&mut card_rgb, bx + br * 0.22, by + br * 0.12, br * 0.9, blue_pen);
            expected_choices.push(vec![mark]);
        } else if q_idx < 38 {
            // Em branco intencional
            expected_choices.push(Vec::new());
        } else {
            // Dupla marcacao intencional (a e b)
            for mark in [0usize, 1usize] {
                let b = &row.bubbles[mark];
                let (bx, by) = bilinear_point(&sg_fid_quad, b.u, b.v);
                let br = (b.r_u * span_px_w * 0.85).max(3.0);
                draw_filled_circle(&mut card_rgb, bx, by, br, blue_pen);
            }
            expected_choices.push(vec![0, 1]);
        }
    }

    // Sombra + rotacao 2.5 deg + JPEG
    let (cw, ch) = card_rgb.dimensions();
    for y in 0..ch {
        let fy = y as f32 / ch as f32;
        for x in 0..cw {
            let fx = x as f32 / cw as f32;
            let shade = 0.76 + 0.24 * (1.0 - 0.55 * fx - 0.45 * fy);
            let p = card_rgb.get_pixel_mut(x, y);
            p[0] = ((p[0] as f32) * shade).clamp(0.0, 255.0) as u8;
            p[1] = ((p[1] as f32) * shade).clamp(0.0, 255.0) as u8;
            p[2] = ((p[2] as f32) * shade).clamp(0.0, 255.0) as u8;
        }
    }
    let sg_rotated = rotate_about_center(
        &card_rgb,
        2.5_f32.to_radians(),
        Interpolation::Bilinear,
        imageproc::geometric_transformations::Border::Constant(Rgb([220, 220, 220])),
    );
    let mut sg_jpg = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(sg_rotated)
        .write_to(&mut sg_jpg, ImageFormat::Jpeg)
        .unwrap();
    let sg_resp = grade_image(
        &sg_jpg.into_inner(),
        &OmrGradeOptions {
            qr_hmac_secret: Some(secret.into()),
            tf_scoring_mode: Some("proportional".into()),
            ..Default::default()
        },
    );
    assert!(sg_resp.success, "OMR 40Q So Gabarito falhou: {:?}", sg_resp.warnings);
    assert!(sg_resp.qr_valid);
    assert!(sg_resp.fiducials_found);
    assert!(sg_resp.needs_review, "Deve sinalizar conferencia pelas brancas/duplas");
    assert_eq!(sg_resp.variation_code.as_deref(), Some("SG-40REAL.0"));
    assert_eq!(sg_resp.questions.len(), 40);
    for (idx, q_got) in sg_resp.questions.iter().enumerate() {
        assert_eq!(
            q_got.selected_indices, expected_choices[idx],
            "So Gabarito 40Q divergencia em Q{}",
            idx + 1
        );
        if idx >= 35 && idx < 38 {
            assert_eq!(q_got.status, "blank", "Q{} deveria ser blank", idx + 1);
        } else if idx >= 38 {
            assert_eq!(q_got.status, "multiple_marked", "Q{} deveria ser multiple_marked", idx + 1);
        } else {
            assert_eq!(q_got.status, "marked_single", "Q{} deveria ser marked_single", idx + 1);
        }
    }
    assert!(
        (sg_resp.objective_score - expected_score).abs() < 0.01,
        "Score esperado {expected_score} != {}",
        sg_resp.objective_score
    );
    let sg_crop = STANDARD.decode(sg_resp.annotated_image_base64.unwrap()).unwrap();
    assert!(sg_crop.len() <= 340 * 1024);

    // === Parte B: Prova Completa de 40 questoes (34 MC + 4 V/F x2 + 2 Discursivas, separate_sheet, aluno nominal) ===
    let mut full_qs: Vec<VariationQuestionModel> = Vec::with_capacity(40);
    let mut full_q_stream = String::new();
    for o in 1..=34u32 {
        let correct = (o as usize) % 5;
        full_q_stream.push(char::from(b'0' + (correct as u8)));
        full_qs.push(VariationQuestionModel {
            order: o,
            question_id: format!("fq-{o}"),
            question_type: "mc".into(),
            points: 0.25,
            stem_text: format!("Enunciado da questão {o} sobre ciências."),
            stem_doc: None,
            options: (0..5)
                .map(|i| QuestionOptionModel {
                    id: format!("o{i}"),
                    text: format!("Alternativa {i}"),
                    doc: None,
                    is_correct: i == correct,
                })
                .collect(),
            discursive_lines: 0,
            drawing_box_lines: 0,
        });
    }
    for o in 35..=38u32 {
        full_q_stream.push_str("(t:10)");
        full_qs.push(VariationQuestionModel {
            order: o,
            question_id: format!("fq-{o}"),
            question_type: "tf".into(),
            points: 0.25,
            stem_text: format!("Julgue os itens da questão {o}:"),
            stem_doc: None,
            options: vec![
                QuestionOptionModel { id: "v".into(), text: "Item 1".into(), doc: None, is_correct: true },
                QuestionOptionModel { id: "f".into(), text: "Item 2".into(), doc: None, is_correct: false },
            ],
            discursive_lines: 0,
            drawing_box_lines: 0,
        });
    }
    for o in 39..=40u32 {
        full_q_stream.push_str("(d)");
        full_qs.push(VariationQuestionModel {
            order: o,
            question_id: format!("fq-{o}"),
            question_type: "open".into(),
            points: 0.25,
            stem_text: format!("Disserte brevemente na questão {o}."),
            stem_doc: None,
            options: Vec::new(),
            discursive_lines: 3,
            drawing_box_lines: 0,
        });
    }

    let body_full = format!(
        "EX-40REAL;0;;p;5;25;st-ana;2026401;Ana%20J%C3%BAlia%20Concei%C3%A7%C3%A3o|{full_q_stream}"
    );
    let qr_full = sign_mpmv2_body(&body_full, secret);
    let mut full_req = make_exam_request("economic", false, "a4", 1);
    full_req.layout.answer_sheet_position = "separate_sheet".into();
    full_req.variations[0].variation_code = "EX-40REAL.0".into();
    full_req.variations[0].qr_text = Some(qr_full);
    full_req.variations[0].student = Some(StudentInfoModel {
        id: "st-ana".into(),
        code: "2026401".into(),
        name: "Ana Júlia Conceição".into(),
    });
    full_req.variations[0].questions = full_qs;

    let (_full_pdf, full_pages, full_docs) = compile_exam_pdf(&full_req, fonts).unwrap();
    assert!(full_pages >= 2, "Prova completa 40Q + folha separada deve ter >= 2 paginas");

    let doc0 = &full_docs[0];
    let last_idx = doc0.pages.len() - 1;
    let pix = typst_render::render(&doc0.pages[last_idx], 2.5);
    let mut last_rgb = image::load_from_memory(&pix.encode_png().unwrap()).unwrap().to_rgb8();
    let last_gray = DynamicImage::ImageRgb8(last_rgb.clone()).to_luma8();

    let full_obj_specs = normalize_omr_questions_from_variation(&full_req.variations[0].questions);
    assert_eq!(full_obj_specs.len(), 38);
    let full_spec = compute_omr_layout(&full_obj_specs);
    assert_eq!(full_spec.rows.len(), 42);

    let (_fq, f_qr_quad) = detect_qr_code(&last_gray).expect("QR MPMV2 prova 40Q ausente");
    let f_fid_quad = detect_fiducial_quad(&last_gray, &full_spec, Some(&f_qr_quad))
        .expect("Fiduciais prova 40Q ausentes");
    let f_span_w = f_fid_quad[1][0] - f_fid_quad[0][0];

    for (r_idx, row) in full_spec.rows.iter().enumerate() {
        let bubble_idx = if row.question_type == "mc" {
            (row.question_order as usize) % 5
        } else {
            row.sub_item_index // sub 0 -> V (0), sub 1 -> F (1)
        };
        let b = &row.bubbles[bubble_idx];
        let (bx, by) = bilinear_point(&f_fid_quad, b.u, b.v);
        let br = (b.r_u * f_span_w * 0.85).max(3.0);
        draw_filled_circle(&mut last_rgb, bx, by, br, blue_pen);
        let _ = r_idx;
    }

    let full_rot = rotate_about_center(
        &last_rgb,
        -2.0_f32.to_radians(),
        Interpolation::Bilinear,
        imageproc::geometric_transformations::Border::Constant(Rgb([220, 220, 220])),
    );
    let mut full_jpg = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(full_rot)
        .write_to(&mut full_jpg, ImageFormat::Jpeg)
        .unwrap();
    let full_resp = grade_image(
        &full_jpg.into_inner(),
        &OmrGradeOptions {
            qr_hmac_secret: Some(secret.into()),
            tf_scoring_mode: Some("proportional".into()),
            ..Default::default()
        },
    );
    assert!(full_resp.success, "OMR prova completa 40Q falhou: {:?}", full_resp.warnings);
    assert_eq!(full_resp.questions.len(), 40);
    assert_eq!(
        full_resp.student.as_ref().map(|s| s.name.as_str()),
        Some("Ana Júlia Conceição")
    );
    assert!((full_resp.objective_score - 9.5).abs() < 0.01);
    for q in &full_resp.questions[..38] {
        assert!(q.is_correct, "Questao objetiva Q{} incorreta", q.order);
    }
    assert_eq!(full_resp.questions[38].question_type, "open");
    assert_eq!(full_resp.questions[39].question_type, "open");
}
