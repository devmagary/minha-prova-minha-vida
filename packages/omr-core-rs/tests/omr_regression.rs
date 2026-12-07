use base64::{engine::general_purpose::STANDARD, Engine as _};
use hmac::{Hmac, Mac};
use omr_core_rs::geometry::{compute_omr_layout, ObjectiveQuestionSpec};
use omr_core_rs::models::OmrGradeOptions;
use omr_core_rs::qr::verify_qr_payload;
use omr_core_rs::{detect_qr_and_fiducials, grade_image};
use sha2::Sha256;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExpectedQuestion {
    order: u32,
    #[serde(rename = "type")]
    question_type: String,
    status: String,
    selected_indices: Vec<usize>,
    tf_marks: Vec<String>,
    is_correct: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FixtureCase {
    file: String,
    secret: String,
    expected_variation_code: String,
    expected_job_code: String,
    expected_student_code: Option<String>,
    expected_max_objective_score: f64,
    expected_score_proportional: f64,
    expected_score_all_or_nothing: f64,
    expected_needs_review: bool,
    expected_questions: Vec<ExpectedQuestion>,
}

#[derive(Deserialize)]
struct Manifest {
    fixtures: Vec<FixtureCase>,
}

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("fixtures")
}

#[test]
fn v1_fixtures_regression_and_accuracy() {
    let dir = fixtures_dir();
    let manifest_raw = fs::read_to_string(dir.join("manifest.json")).expect("manifest.json ausente");
    let manifest: Manifest = serde_json::from_str(&manifest_raw).expect("manifest.json invalido");
    assert!(!manifest.fixtures.is_empty());

    let mut passed_cases = 0usize;
    let total_cases = manifest.fixtures.len();
    let mut failures: Vec<String> = Vec::new();
    let mut timings_ms: Vec<f64> = Vec::with_capacity(total_cases);

    for case in &manifest.fixtures {
        let img_bytes = fs::read(dir.join(&case.file)).expect("falha ao ler imagem fixture");

        // 1. Pre-deteccao rapida de captura assistida
        let quick = detect_qr_and_fiducials(&img_bytes, Some(&case.secret));
        if !(quick.qr_found && quick.qr_valid && quick.fiducials_found && quick.ready_to_capture) {
            failures.push(format!(
                "{}: quick detect failed (qr_found={}, qr_valid={}, fiducials={})",
                case.file, quick.qr_found, quick.qr_valid, quick.fiducials_found
            ));
            continue;
        }

        // 2. Correcao em modo proportional (com medicao de latencia)
        let t0 = Instant::now();
        let res_prop = grade_image(
            &img_bytes,
            &OmrGradeOptions {
                qr_hmac_secret: Some(case.secret.clone()),
                tf_scoring_mode: Some("proportional".into()),
                ..Default::default()
            },
        );
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        timings_ms.push(elapsed_ms);
        println!("[omr-native] {}: {:.1} ms", case.file, elapsed_ms);
        if !res_prop.success {
            failures.push(format!("{}: grade_image falhou: {:?}", case.file, res_prop.warnings));
            continue;
        }
        assert!(res_prop.qr_valid && res_prop.fiducials_found);
        assert_eq!(
            res_prop.variation_code.as_deref(),
            Some(case.expected_variation_code.as_str()),
            "{}: variationCode divergente",
            case.file
        );
        assert_eq!(
            res_prop.job_code.as_deref(),
            Some(case.expected_job_code.as_str()),
            "{}: jobCode divergente",
            case.file
        );
        assert_eq!(
            res_prop.student.as_ref().map(|s| s.code.as_str()),
            case.expected_student_code.as_deref(),
            "{}: student.code divergente",
            case.file
        );
        assert!(
            (res_prop.max_objective_score - case.expected_max_objective_score).abs() < 1e-6,
            "{}: maxObjectiveScore divergente",
            case.file
        );
        assert!(
            (res_prop.objective_score - case.expected_score_proportional).abs() < 1e-6,
            "{}: objectiveScore proportional esperado={} obtido={}",
            case.file,
            case.expected_score_proportional,
            res_prop.objective_score
        );
        assert_eq!(
            res_prop.needs_review, case.expected_needs_review,
            "{}: needsReview divergente",
            case.file
        );

        // Recorte auditavel anotado deve estar presente e <= 350 KB
        let b64 = res_prop
            .annotated_image_base64
            .as_deref()
            .expect("recorte anotado ausente");
        let decoded_jpg = STANDARD.decode(b64).expect("base64 invalido");
        assert!(decoded_jpg.len() > 2000 && decoded_jpg.len() <= 350 * 1024);

        assert_eq!(
            res_prop.questions.len(),
            case.expected_questions.len(),
            "{}: quantidade de questoes divergente",
            case.file
        );
        for (got, exp) in res_prop.questions.iter().zip(case.expected_questions.iter()) {
            assert_eq!(got.order, exp.order, "{} Q{}", case.file, exp.order);
            assert_eq!(got.question_type, exp.question_type, "{} Q{}", case.file, exp.order);
            assert_eq!(got.status, exp.status, "{} Q{} status", case.file, exp.order);
            assert_eq!(
                got.selected_indices, exp.selected_indices,
                "{} Q{} selectedIndices",
                case.file, exp.order
            );
            assert_eq!(got.tf_marks, exp.tf_marks, "{} Q{} tfMarks", case.file, exp.order);
            assert_eq!(got.is_correct, exp.is_correct, "{} Q{} isCorrect", case.file, exp.order);
        }

        // 3. Correcao em modo all_or_nothing
        let res_all = grade_image(
            &img_bytes,
            &OmrGradeOptions {
                qr_hmac_secret: Some(case.secret.clone()),
                tf_scoring_mode: Some("all_or_nothing".into()),
                ..Default::default()
            },
        );
        assert!(res_all.success);
        assert!(
            (res_all.objective_score - case.expected_score_all_or_nothing).abs() < 1e-6,
            "{}: all_or_nothing esperado={} obtido={}",
            case.file,
            case.expected_score_all_or_nothing,
            res_all.objective_score
        );

        // 4. Segredo HMAC invalido deve falhar explicitamente
        let res_bad = grade_image(
            &img_bytes,
            &OmrGradeOptions {
                qr_hmac_secret: Some("wrong-secret".into()),
                ..Default::default()
            },
        );
        assert!(!res_bad.success);
        assert!(!res_bad.qr_valid);
        assert_eq!(res_bad.qr_reason.as_deref(), Some("invalid_signature"));

        passed_cases += 1;
    }

    assert!(failures.is_empty(), "Falhas nas fixtures:\n{}", failures.join("\n"));
    let avg_ms = timings_ms.iter().sum::<f64>() / timings_ms.len().max(1) as f64;
    let max_ms = timings_ms.iter().copied().fold(0.0f64, f64::max);
    println!(
        "[omr-native] Acuracia: {}/{} | media={:.1} ms | max={:.1} ms",
        passed_cases, total_cases, avg_ms, max_ms
    );
    let accuracy = (passed_cases as f64) / (total_cases as f64);
    assert!(accuracy >= 0.99, "Acuracia {:.2}% abaixo de 99%", accuracy * 100.0);
    assert_eq!(passed_cases, total_cases, "Todas as fixtures deterministicas devem passar 100%");
}

fn sign_mpmv2(body: &str, secret: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("hmac");
    mac.update(body.as_bytes());
    let sig = hex::encode(mac.finalize().into_bytes());
    format!("MPMV2:{body}.{}", &sig[..24])
}

#[test]
fn mpmv2_decode_and_hmac_parity() {
    let secret = "segredo-simulado-40q-2026";
    // 40 questoes MC padrao + aluno com acentuacao + ponto-e-virgula escapado
    let body_mc40 = "SG-40MC01;0;;p;5;25;st1;2026%2E001;Jo%C3%A3o%20Pedro%20%3BA|0123401234012340123401234012340123401234";
    let qr_mc40 = sign_mpmv2(body_mc40, secret);
    let (ok, val_opt, err) = verify_qr_payload(&qr_mc40, Some(secret));
    assert!(ok, "Falha ao verificar MPMV2: {:?}", err);
    let val = val_opt.expect("payload presente");
    assert_eq!(val["jc"], "SG-40MC01");
    assert_eq!(val["vc"], "SG-40MC01.0");
    assert_eq!(val["st"]["code"], "2026.001");
    assert_eq!(val["st"]["name"], "João Pedro ;A");
    let qs = val["q"].as_array().expect("q array");
    assert_eq!(qs.len(), 40);
    assert_eq!(qs[0]["o"], 1);
    assert_eq!(qs[0]["t"], "mc");
    assert_eq!(qs[0]["pc"], 25);
    assert_eq!(qs[0]["n"], 5);
    assert_eq!(qs[39]["o"], 40);
    assert_eq!(qs[39]["k"], 4);

    // Token misto com MC customizada (4 alt), V/F e Discursiva
    let body_mixed = "EX-MIX;2;CUSTOM%2E2;a;5;50|(m:4:100:2)(t:101)(d)_(d:150:10)";
    let qr_mixed = sign_mpmv2(body_mixed, secret);
    let (ok_m, val_m_opt, err_m) = verify_qr_payload(&qr_mixed, Some(secret));
    assert!(ok_m, "Falha no token misto MPMV2: {:?}", err_m);
    let val_m = val_m_opt.unwrap();
    assert_eq!(val_m["vc"], "CUSTOM.2");
    assert_eq!(val_m["tfm"], "a");
    let qm = val_m["q"].as_array().unwrap();
    assert_eq!(qm.len(), 5);
    assert_eq!(qm[0]["n"], 4);
    assert_eq!(qm[0]["pc"], 100);
    assert_eq!(qm[0]["k"], 2);
    assert_eq!(qm[1]["t"], "tf");
    assert_eq!(qm[1]["k"], serde_json::json!([1, 0, 1]));
    assert_eq!(qm[2]["t"], "open");
    assert_eq!(qm[3]["t"], "mc");
    assert!(qm[3]["k"].is_null());
    assert_eq!(qm[4]["o"], 10);
    assert_eq!(qm[4]["pc"], 150);

    // Rejeicao por adulteracao no MPMV2
    let mut tampered = qr_mc40.clone();
    let replacement = if tampered.ends_with('a') { "b" } else { "a" };
    tampered.pop();
    tampered.push_str(replacement);
    let (ok_bad, _, reason_bad) = verify_qr_payload(&tampered, Some(secret));
    assert!(!ok_bad);
    assert_eq!(reason_bad.as_deref(), Some("invalid_signature"));
}

#[test]
fn two_column_geometry_invariants_for_20_and_40_questions() {
    // 10 questoes: mantem V1 1 coluna exata
    let qs10: Vec<ObjectiveQuestionSpec> = (1..=10)
        .map(|o| ObjectiveQuestionSpec {
            order: o,
            question_type: "mc".into(),
            n_items: 5,
        })
        .collect();
    let spec10 = compute_omr_layout(&qs10);
    assert!((spec10.card_w_mm - 122.5).abs() < 1e-4);
    assert_eq!(spec10.rows.len(), 10);

    for count in [20u32, 40u32, 60u32] {
        let qs: Vec<ObjectiveQuestionSpec> = (1..=count)
            .map(|o| ObjectiveQuestionSpec {
                order: o,
                question_type: "mc".into(),
                n_items: 5,
            })
            .collect();
        let spec = compute_omr_layout(&qs);
        assert_eq!(spec.rows.len(), count as usize);
        assert!(spec.card_w_mm > 122.5);

        let half = (count as usize).div_ceil(2);
        let col0_max_u = spec.rows[..half]
            .iter()
            .flat_map(|r| r.bubbles.iter().map(|b| b.u + b.r_u))
            .fold(0.0f32, f32::max);
        let col1_min_label_u = spec.rows[half..]
            .iter()
            .map(|r| r.label_u)
            .fold(f32::MAX, f32::min);
        assert!(
            col0_max_u < col1_min_label_u,
            "Coluna 0 e Coluna 1 colidiram para {count} questoes: col0_max_u={col0_max_u} >= col1_min_label_u={col1_min_label_u}"
        );

        for row in &spec.rows {
            for b in &row.bubbles {
                assert!(b.u - b.r_u > 0.05 && b.u + b.r_u < 0.96, "Bolha fora do span X em {count}Q");
                assert!(b.v - b.r_v > 0.04 && b.v + b.r_v < 0.97, "Bolha fora do span Y em {count}Q");
            }
        }
    }
}
