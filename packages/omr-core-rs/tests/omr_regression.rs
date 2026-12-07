use base64::{engine::general_purpose::STANDARD, Engine as _};
use omr_core_rs::models::OmrGradeOptions;
use omr_core_rs::{detect_qr_and_fiducials, grade_image};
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
