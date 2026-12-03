from __future__ import annotations

import base64
import cv2
import numpy as np
import pypdfium2 as pdfium
from fastapi.testclient import TestClient

from app.main import app
from app.models import ExamCompileRequest, HeaderConfig, LayoutConfig, MarginsCm
from app.omr.scanner import (
    PX_PER_MM,
    _collect_square_candidates,
    _detect_qr_code,
    _select_fiducial_quad,
    grade_omr_image,
)
from app.pdf.omr_geometry import compute_omr_layout
from app.pdf.typst_builder import compile_exam_pdf
from app.qr_helper import sign_qr_payload


SECRET = "test-secret"


def _build_signed_omr_request() -> tuple[ExamCompileRequest, str]:
    qr_payload = {
        "v": 1,
        "jc": "JOB-E2E-01",
        "vi": 0,
        "vc": "JOB-E2E-01-V01",
        "st": {"id": "stu-1", "code": "2026001", "name": "Ana Beatriz Lima"},
        "tfm": "p",
        "q": [
            {"o": 1, "t": "mc", "pc": 200, "k": 1, "n": 5},
            {"o": 2, "t": "mc", "pc": 200, "k": 3, "n": 5},
            {"o": 3, "t": "mc", "pc": 200, "k": 2, "n": 5},
            {"o": 4, "t": "tf", "pc": 300, "k": [1, 0, 1], "n": 3},
            {"o": 5, "t": "tf", "pc": 100, "k": [0, 1, 0], "n": 3},
        ],
    }
    qr_text = sign_qr_payload(qr_payload, SECRET)

    opts_5 = [
        {"id": f"o{i}", "text": f"Opcao {chr(65 + i)}", "isCorrect": False}
        for i in range(5)
    ]
    opts_3 = [
        {"id": f"tf{i}", "text": f"Afirmativa {i + 1}", "isCorrect": i % 2 == 0}
        for i in range(3)
    ]

    req = ExamCompileRequest(
        examTitle="Simulado E2E OMR",
        totalScore=10.0,
        tfScoringMode="proportional",
        resultPortalUrl="https://minhaprova.app/resultado",
        watermarkMode="hourly_educational",
        watermarkLabel="USO EDUCACIONAL GRATUITO - 2026-12-03 04h",
        header=HeaderConfig(
            institution="Instituto Teste OMR",
            discipline="Matematica",
            professor="Prof. Dev",
        ),
        layout=LayoutConfig(
            preset="ultra_compact",
            columns=2,
            marginsCm=MarginsCm(top=0.5, right=0.5, bottom=0.5, left=0.5),
            fontSizePt=8.5,
            compactHeader=True,
            paperSize="a4",
            duplex=False,
            answerSheetPosition="first_page",
        ),
        variations=[
            {
                "variationIndex": 0,
                "variationCode": "JOB-E2E-01-V01",
                "qrText": qr_text,
                "student": {"id": "stu-1", "code": "2026001", "name": "Ana Beatriz Lima"},
                "questions": [
                    {
                        "order": 1,
                        "questionId": "q1",
                        "type": "mc",
                        "points": 2.0,
                        "stemText": "Calcule $\\frac{4}{2}$.",
                        "options": opts_5,
                    },
                    {
                        "order": 2,
                        "questionId": "q2",
                        "type": "mc",
                        "points": 2.0,
                        "stemText": "Valor de $\\sqrt{16}$.",
                        "options": opts_5,
                    },
                    {
                        "order": 3,
                        "questionId": "q3",
                        "type": "mc",
                        "points": 2.0,
                        "stemText": "Soma $2 + 1$.",
                        "options": opts_5,
                    },
                    {
                        "order": 4,
                        "questionId": "q4",
                        "type": "tf",
                        "points": 3.0,
                        "stemText": "Julgue os itens.",
                        "options": opts_3,
                    },
                    {
                        "order": 5,
                        "questionId": "q5",
                        "type": "tf",
                        "points": 1.0,
                        "stemText": "Julgue novamente.",
                        "options": opts_3,
                    },
                ],
            }
        ],
    )
    return req, qr_text


def _paint_synthetic_marks(img_bgr: np.ndarray, marks: dict[tuple[int, int], list[int]]) -> np.ndarray:
    """Pinta bolhas no gabarito original antes de aplicar rotacao, perspectiva e ruido."""
    objective_qs = [
        {"order": 1, "type": "mc", "nItems": 5},
        {"order": 2, "type": "mc", "nItems": 5},
        {"order": 3, "type": "mc", "nItems": 5},
        {"order": 4, "type": "tf", "nItems": 3},
        {"order": 5, "type": "tf", "nItems": 3},
    ]
    spec = compute_omr_layout(objective_qs)
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    _, qr_quad = _detect_qr_code(img_bgr)
    assert qr_quad is not None, "QR nao encontrado na pagina compilada"

    cands = _collect_square_candidates(gray, qr_quad)
    fid_quad = _select_fiducial_quad(cands, spec, qr_quad)
    assert fid_quad is not None, "4 fiduciais nao encontrados na pagina compilada"

    warp_w = int(round(spec.fid_span_w_mm * PX_PER_MM))
    warp_h = int(round(spec.fid_span_h_mm * PX_PER_MM))
    dst_quad = np.array(
        [[0.0, 0.0], [float(warp_w), 0.0], [float(warp_w), float(warp_h)], [0.0, float(warp_h)]],
        dtype=np.float32,
    )
    inv_m = cv2.getPerspectiveTransform(dst_quad, fid_quad)

    out = img_bgr.copy()
    for row in spec.rows:
        chosen = marks.get((row.question_order, row.sub_item_index), [])
        for b_idx in chosen:
            b = row.bubbles[b_idx]
            pt_canon = np.array([[[b.u * warp_w, b.v * warp_h]]], dtype=np.float32)
            pt_img = cv2.perspectiveTransform(pt_canon, inv_m)[0][0]
            edge_canon = np.array([[[(b.u + b.r_u) * warp_w, b.v * warp_h]]], dtype=np.float32)
            edge_img = cv2.perspectiveTransform(edge_canon, inv_m)[0][0]
            r_img = max(5, int(round(float(np.linalg.norm(edge_img - pt_img)) * 0.86)))
            cv2.circle(out, (int(round(pt_img[0])), int(round(pt_img[1]))), r_img, (28, 22, 20), -1)

    return out


def _apply_camera_distortion(img_bgr: np.ndarray, angle_deg: float = 4.0) -> np.ndarray:
    """Simula foto de celular com inclinacao de 4 graus, leve perspectiva e ruido gaussiano."""
    h, w = img_bgr.shape[:2]
    center = (w / 2.0, h / 2.0)
    rot_m = cv2.getRotationMatrix2D(center, angle_deg, 0.94)
    rotated = cv2.warpAffine(img_bgr, rot_m, (w, h), borderValue=(245, 245, 245))

    src_pts = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32)
    dst_pts = np.array(
        [[w * 0.02, h * 0.015], [w * 0.985, h * 0.03], [w * 0.97, h * 0.98], [w * 0.01, h * 0.965]],
        dtype=np.float32,
    )
    persp_m = cv2.getPerspectiveTransform(src_pts, dst_pts)
    warped = cv2.warpPerspective(rotated, persp_m, (w, h), borderValue=(242, 242, 242))

    rng = np.random.default_rng(42)
    noise = rng.normal(0.0, 5.0, warped.shape).astype(np.float32)
    noisy = np.clip(warped.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    return noisy


def test_omr_e2e_ultra_compact_rotated_perspective_and_api():
    req, _ = _build_signed_omr_request()
    pdf_bytes, page_count = compile_exam_pdf(req)
    assert page_count >= 1

    doc = pdfium.PdfDocument(pdf_bytes)
    try:
        pil_img = doc[0].render(scale=200 / 72).to_pil().convert("RGB")
    finally:
        doc.close()

    base_bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)

    # Simulacao: Q1 acerto (b=1), Q2 erro (a=0, resp d=3), Q3 dupla (b=1, c=2),
    # Q4 V/F 2/3 acerto (T, F, F vs T, F, T), Q5 V/F 3/3 acerto (F, T, F)
    marked_bgr = _paint_synthetic_marks(
        base_bgr,
        {
            (1, 0): [1],
            (2, 0): [0],
            (3, 0): [1, 2],
            (4, 0): [0],  # V -> T
            (4, 1): [1],  # F -> F
            (4, 2): [1],  # F (errado, chave T)
            (5, 0): [1],  # F -> F
            (5, 1): [0],  # V -> T
            (5, 2): [1],  # F -> F
        },
    )
    camera_bgr = _apply_camera_distortion(marked_bgr, angle_deg=4.0)
    ok_enc, png_buf = cv2.imencode(".png", camera_bgr)
    assert ok_enc
    image_bytes = png_buf.tobytes()

    # 1. Chamada direta (proportional)
    res_prop = grade_omr_image(image_bytes, qr_hmac_secret=SECRET)
    assert res_prop.success is True
    assert res_prop.qrValid is True
    assert res_prop.fiducialsFound is True
    assert res_prop.variationCode == "JOB-E2E-01-V01"
    assert res_prop.jobCode == "JOB-E2E-01"
    assert res_prop.student is not None and res_prop.student.code == "2026001"
    assert res_prop.maxObjectiveScore == 10.0
    assert res_prop.objectiveScore == 5.0  # 2.0 + 0 + 0 + 2.0 + 1.0
    assert res_prop.needsReview is True
    assert res_prop.annotatedImageBase64 is not None
    assert len(base64.b64decode(res_prop.annotatedImageBase64)) > 1000

    q1, q2, q3, q4, q5 = res_prop.questions
    assert (q1.status, q1.selectedIndices, q1.isCorrect, q1.earnedPoints) == ("marked_single", [1], True, 2.0)
    assert (q2.status, q2.selectedIndices, q2.isCorrect, q2.earnedPoints) == ("marked_single", [0], False, 0.0)
    assert (q3.status, q3.selectedIndices, q3.isCorrect, q3.needsReview, q3.earnedPoints) == (
        "multiple_marked",
        [1, 2],
        False,
        True,
        0.0,
    )
    assert (q4.tfMarks, q4.isCorrect, q4.earnedPoints) == (["T", "F", "F"], False, 2.0)
    assert (q5.tfMarks, q5.isCorrect, q5.earnedPoints) == (["F", "T", "F"], True, 1.0)

    # 2. Endpoint FastAPI em modo all_or_nothing
    client = TestClient(app)
    resp = client.post(
        "/v1/omr/grade",
        files={"file": ("cartao.png", image_bytes, "image/png")},
        data={"qrHmacSecret": SECRET, "tfScoringMode": "all_or_nothing"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    assert body["objectiveScore"] == 3.0  # Q1(2.0) + Q5(1.0); Q4 parcial vira 0.0

    # 3. Validacao de seguranca HMAC: segredo errado deve rejeitar QR
    resp_bad = client.post(
        "/v1/omr/grade",
        files={"file": ("cartao.png", image_bytes, "image/png")},
        data={"qrHmacSecret": "wrong-secret"},
    )
    assert resp_bad.status_code == 200
    bad_body = resp_bad.json()
    assert bad_body["success"] is False
    assert bad_body["qrValid"] is False
    assert bad_body["qrReason"] == "invalid_signature"
