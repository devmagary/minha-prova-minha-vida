from __future__ import annotations

import base64
import itertools
import json
import math
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
import zxingcpp

from app.models import OMRGradeResponse, OMRQuestionGrade, StudentInfoModel
from app.pdf.omr_geometry import OmrLayoutSpec, compute_omr_layout
from app.qr_helper import verify_qr_payload


PX_PER_MM = 12.0


@dataclass
class _SquareCandidate:
    cx: float
    cy: float
    area: float
    rectangularity: float
    solidity: float
    aspect: float
    mean_gray: float
    contour: np.ndarray


def _decode_image_bytes(image_bytes: bytes) -> np.ndarray:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        raise ValueError("Nao foi possivel decodificar a imagem enviada.")
    return img


def _zxing_pos_to_quad(pos: Any) -> np.ndarray | None:
    if pos is None:
        return None
    try:
        pts = np.array(
            [
                [pos.top_left.x, pos.top_left.y],
                [pos.top_right.x, pos.top_right.y],
                [pos.bottom_right.x, pos.bottom_right.y],
                [pos.bottom_left.x, pos.bottom_left.y],
            ],
            dtype=np.float32,
        )
        if pts.shape == (4, 2) and np.all(np.isfinite(pts)):
            return pts
    except Exception:
        return None
    return None


def _detect_qr_code(img_bgr: np.ndarray) -> tuple[str | None, np.ndarray | None]:
    """Tenta ler o QR Code com multiplas passagens (RGB, CLAHE, escala 2x)."""
    h, w = img_bgr.shape[:2]
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

    def _try_read(mat: np.ndarray, scale: float = 1.0, ox: int = 0, oy: int = 0) -> tuple[str | None, np.ndarray | None]:
        results = zxingcpp.read_barcodes(mat)
        for res in results:
            if res.text:
                quad = _zxing_pos_to_quad(getattr(res, "position", None))
                if quad is not None:
                    quad = quad / scale + np.array([[ox, oy]], dtype=np.float32)
                return res.text, quad
        return None, None

    # Passagem 1: BGR convertido para RGB e Grayscale original
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    for mat in (rgb, gray):
        txt, quad = _try_read(mat)
        if txt:
            return txt, quad

    # Passagem 2: CLAHE para fotos com sombra / baixo contraste
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8)).apply(gray)
    txt, quad = _try_read(clahe)
    if txt:
        return txt, quad

    # Passagem 3: Upscale 2x (inteira se <= 2000px, senao quadrantes)
    if max(h, w) <= 2200:
        up = cv2.resize(clahe, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC)
        txt, quad = _try_read(up, scale=2.0)
        if txt:
            return txt, quad
    else:
        crops = [
            (0, 0, int(w * 0.65), int(h * 0.65)),
            (0, int(h * 0.35), int(w * 0.65), h),
            (int(w * 0.35), 0, w, int(h * 0.65)),
        ]
        for x0, y0, x1, y1 in crops:
            roi = clahe[y0:y1, x0:x1]
            up = cv2.resize(roi, None, fx=1.75, fy=1.75, interpolation=cv2.INTER_CUBIC)
            txt, quad = _try_read(up, scale=1.75, ox=x0, oy=y0)
            if txt:
                return txt, quad

    # Fallback OpenCV QRCodeDetector
    detector = cv2.QRCodeDetector()
    data, points, _ = detector.detectAndDecode(gray)
    if data:
        quad = points[0].astype(np.float32) if points is not None and len(points) > 0 else None
        return data, quad

    return None, None


def _parse_qr_questions_and_meta(
    payload: dict[str, Any],
    tf_override: str | None = None,
    questions_spec_override: list[dict[str, Any]] | None = None,
    answer_key_override: list[dict[str, Any]] | None = None,
) -> tuple[str | None, StudentInfoModel | None, str, list[dict[str, Any]]]:
    """Normaliza payload MPMV1 (compacto) ou payload amigavel em lista canonica de questoes."""
    variation_code = payload.get("vc") or payload.get("variationCode")
    st_raw = payload.get("st") or payload.get("student")
    student = None
    if isinstance(st_raw, dict):
        student = StudentInfoModel(
            id=str(st_raw.get("id", "")),
            code=str(st_raw.get("code", "")),
            name=str(st_raw.get("name", "")),
        )

    tfm_raw = tf_override or payload.get("tfm") or payload.get("tfScoringMode") or "p"
    tf_mode = "all_or_nothing" if tfm_raw in ("a", "all_or_nothing") else "proportional"

    spec_by_order: dict[int, dict[str, Any]] = {}
    if questions_spec_override:
        for s in questions_spec_override:
            if "order" in s:
                spec_by_order[int(s["order"])] = s

    key_by_order: dict[int, Any] = {}
    if answer_key_override:
        for ak in answer_key_override:
            if "order" in ak:
                key_by_order[int(ak["order"])] = ak

    raw_qs = payload.get("q") or payload.get("questions") or []
    questions: list[dict[str, Any]] = []

    for idx, q in enumerate(raw_qs):
        order = int(q.get("o") or q.get("order") or (idx + 1))
        qtype = str(q.get("t") or q.get("type") or "mc")
        if "pc" in q:
            points = float(q["pc"]) / 100.0
        else:
            points = float(q.get("points", 1.0))

        expected = q.get("k") if "k" in q else q.get("expected")
        if order in key_by_order and expected is None:
            expected = key_by_order[order].get("expected")

        n_items = q.get("n") if "n" in q else q.get("nItems")
        if order in spec_by_order and not n_items:
            n_items = spec_by_order[order].get("nItems")

        if qtype == "tf":
            if not n_items and isinstance(expected, list):
                n_items = len(expected)
            n_items = max(1, min(8, int(n_items or 2)))
        elif qtype == "mc":
            min_n = (int(expected) + 1) if isinstance(expected, int) else 5
            n_items = max(2, min(8, int(n_items or max(5, min_n))))
        else:
            n_items = 0

        questions.append(
            {
                "order": order,
                "type": qtype,
                "points": points,
                "nItems": n_items,
                "expected": expected,
            }
        )

    if not questions and questions_spec_override:
        for s in questions_spec_override:
            order = int(s["order"])
            qtype = str(s["type"])
            expected = key_by_order.get(order, {}).get("expected")
            questions.append(
                {
                    "order": order,
                    "type": qtype,
                    "points": float(s.get("points", 1.0)),
                    "nItems": int(s.get("nItems", 5 if qtype == "mc" else 2)),
                    "expected": expected,
                }
            )

    return variation_code, student, tf_mode, questions


def _point_in_expanded_quad(pt: tuple[float, float], quad: np.ndarray, margin_ratio: float = 0.16) -> bool:
    center = quad.mean(axis=0)
    expanded = center + (quad - center) * (1.0 + margin_ratio)
    poly = expanded.reshape((-1, 1, 2)).astype(np.float32)
    return cv2.pointPolygonTest(poly, pt, False) >= 0


def _collect_square_candidates(
    gray: np.ndarray,
    qr_quad: np.ndarray | None,
) -> list[_SquareCandidate]:
    """Detecta quadrados escuros solidos candidatos a marcadores fiduciais OMR."""
    h, w = gray.shape[:2]
    blur = cv2.GaussianBlur(gray, (3, 3), 0)

    # Combinar Adaptive Threshold e Otsu para funcionar tanto em scans limpos quanto fotos com sombra
    adaptive = cv2.adaptiveThreshold(
        blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 35, 10
    )
    _, otsu = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    min_area = max(18.0, (min(h, w) * 0.004) ** 2)
    max_area = (min(h, w) * 0.12) ** 2

    qr_expected_fid_area: float | None = None
    if qr_quad is not None:
        qr_w = float(np.linalg.norm(qr_quad[1] - qr_quad[0]))
        qr_h = float(np.linalg.norm(qr_quad[3] - qr_quad[0]))
        qr_side = (qr_w + qr_h) / 2.0
        # Fiducial tem 5mm enquanto QR util tem ~26.5mm -> fiducial side ~ 0.188 * qr_side
        est_fid_side = qr_side * (5.0 / 26.5)
        qr_expected_fid_area = est_fid_side ** 2

    candidates: list[_SquareCandidate] = []
    for binary in (adaptive, otsu):
        contours, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for cnt in contours:
            area = float(cv2.contourArea(cnt))
            if area < min_area or area > max_area:
                continue

            if qr_expected_fid_area is not None:
                # Mantem margem ampla caso versao do QR varie o quiet-zone
                if area < qr_expected_fid_area * 0.28 or area > qr_expected_fid_area * 4.5:
                    continue

            rect = cv2.minAreaRect(cnt)
            rw, rh = rect[1]
            if rw < 3.0 or rh < 3.0:
                continue
            aspect = min(rw, rh) / max(rw, rh)
            if aspect < 0.65:
                continue

            rect_area = rw * rh
            rectangularity = area / max(1.0, rect_area)
            # Circulos preenchidos tem ~0.785; quadrados solidos tem ~0.90-1.00
            if rectangularity < 0.72:
                continue

            hull = cv2.convexHull(cnt)
            hull_area = float(cv2.contourArea(hull))
            solidity = area / max(1.0, hull_area)
            if solidity < 0.80:
                continue

            m = cv2.moments(cnt)
            if m["m00"] <= 0:
                continue
            cx = float(m["m10"] / m["m00"])
            cy = float(m["m01"] / m["m00"])

            if qr_quad is not None and _point_in_expanded_quad((cx, cy), qr_quad, margin_ratio=0.14):
                continue

            # Verificar se o interior realmente eh escuro
            x, y, bw, bh = cv2.boundingRect(cnt)
            mask = np.zeros((bh, bw), dtype=np.uint8)
            shifted = cnt - np.array([[[x, y]]])
            cv2.drawContours(mask, [shifted], -1, 255, -1)
            mean_gray = float(cv2.mean(gray[y : y + bh, x : x + bw], mask=mask)[0])
            if mean_gray > 140.0:
                continue

            # Deduplicar candidatos proximos detectados nas duas mascaras
            duplicate = False
            for idx, existing in enumerate(candidates):
                if abs(existing.cx - cx) < 6.0 and abs(existing.cy - cy) < 6.0:
                    duplicate = True
                    if rectangularity > existing.rectangularity:
                        candidates[idx] = _SquareCandidate(
                            cx, cy, area, rectangularity, solidity, aspect, mean_gray, cnt
                        )
                    break
            if not duplicate:
                candidates.append(
                    _SquareCandidate(cx, cy, area, rectangularity, solidity, aspect, mean_gray, cnt)
                )

    return candidates


def _order_quad_points(pts: np.ndarray, qr_quad: np.ndarray | None) -> np.ndarray:
    """Ordena 4 pontos em (TL, TR, BR, BL), usando orientacao do QR quando disponivel."""
    pts = np.asarray(pts, dtype=np.float32)
    center = pts.mean(axis=0)

    if qr_quad is not None:
        u_vec = qr_quad[1] - qr_quad[0]
        v_vec = qr_quad[3] - qr_quad[0]
        u_norm = u_vec / max(1e-5, float(np.linalg.norm(u_vec)))
        v_norm = v_vec / max(1e-5, float(np.linalg.norm(v_vec)))
        rel = pts - center
        u_proj = rel @ u_norm
        v_proj = rel @ v_norm
        # Classificar pelos sinais no referencial canonico do cartao
        tl = pts[int(np.argmin(u_proj + v_proj))]
        br = pts[int(np.argmax(u_proj + v_proj))]
        tr = pts[int(np.argmax(u_proj - v_proj))]
        bl = pts[int(np.argmin(u_proj - v_proj))]
        return np.array([tl, tr, br, bl], dtype=np.float32)

    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1).reshape(-1)
    tl = pts[int(np.argmin(s))]
    br = pts[int(np.argmax(s))]
    tr = pts[int(np.argmin(diff))]
    bl = pts[int(np.argmax(diff))]
    return np.array([tl, tr, br, bl], dtype=np.float32)


def _select_fiducial_quad(
    candidates: list[_SquareCandidate],
    spec: OmrLayoutSpec,
    qr_quad: np.ndarray | None,
) -> np.ndarray | None:
    if len(candidates) < 4:
        return None

    filtered = list(candidates)
    qr_center: np.ndarray | None = None
    qr_u: np.ndarray | None = None
    qr_v: np.ndarray | None = None
    qr_side: float = 0.0

    if qr_quad is not None:
        qr_center = qr_quad.mean(axis=0)
        u_raw = qr_quad[1] - qr_quad[0]
        v_raw = qr_quad[3] - qr_quad[0]
        qr_w = float(np.linalg.norm(u_raw))
        qr_h = float(np.linalg.norm(v_raw))
        qr_side = (qr_w + qr_h) / 2.0
        qr_u = u_raw / max(1e-5, qr_w)
        qr_v = v_raw / max(1e-5, qr_h)

        # Manter apenas candidatos que estejam a direita e na faixa vertical do bloco OMR
        roi_filtered: list[_SquareCandidate] = []
        for c in filtered:
            rel = np.array([c.cx, c.cy], dtype=np.float32) - qr_center
            du = float(np.dot(rel, qr_u))
            dv = float(np.dot(rel, qr_v))
            if 0.45 * qr_side <= du <= 6.2 * qr_side and -1.8 * qr_side <= dv <= 6.5 * qr_side:
                roi_filtered.append(c)
        if len(roi_filtered) >= 4:
            filtered = roi_filtered

    # Ordenar por qualidade de quadrado solido e limitar combinacoes para latencia < 15ms
    filtered.sort(
        key=lambda c: (c.rectangularity * 1.4 + c.solidity * 0.8 + c.aspect * 0.8 - c.mean_gray / 255.0),
        reverse=True,
    )
    pool = filtered[:20]

    best_score = float("inf")
    best_quad: np.ndarray | None = None

    for combo in itertools.combinations(pool, 4):
        areas = [c.area for c in combo]
        max_a, min_a = max(areas), min(areas)
        if min_a <= 0 or (max_a / min_a) > 1.75:
            continue

        raw_pts = np.array([[c.cx, c.cy] for c in combo], dtype=np.float32)
        quad = _order_quad_points(raw_pts, qr_quad)
        tl, tr, br, bl = quad

        # Garantir que os 4 pontos sejam distintos
        top_w = float(np.linalg.norm(tr - tl))
        bot_w = float(np.linalg.norm(br - bl))
        left_h = float(np.linalg.norm(bl - tl))
        right_h = float(np.linalg.norm(br - tr))
        if min(top_w, bot_w, left_h, right_h) < 25.0:
            continue

        avg_w = 0.5 * (top_w + bot_w)
        avg_h = 0.5 * (left_h + right_h)
        w_diff = abs(top_w - bot_w) / max(1.0, avg_w)
        h_diff = abs(left_h - right_h) / max(1.0, avg_h)
        if w_diff > 0.25 or h_diff > 0.25:
            continue

        # Checar angulos proximos de 90 graus
        def _cos_angle(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> float:
            v1 = a - b
            v2 = c - b
            denom = float(np.linalg.norm(v1) * np.linalg.norm(v2))
            if denom < 1e-5:
                return 1.0
            return abs(float(np.dot(v1, v2)) / denom)

        max_cos = max(
            _cos_angle(bl, tl, tr),
            _cos_angle(tl, tr, br),
            _cos_angle(tr, br, bl),
            _cos_angle(br, bl, tl),
        )
        if max_cos > 0.38:  # > ~22 graus de desvio ortogonal
            continue

        measured_ratio = avg_w / max(1.0, avg_h)
        ratio_err = abs(measured_ratio - spec.aspect_ratio) / max(0.1, spec.aspect_ratio)
        if ratio_err > 0.28:
            continue

        mean_rect = sum(c.rectangularity for c in combo) / 4.0
        penalty = ratio_err * 3.0 + w_diff + h_diff + max_cos - mean_rect * 0.9

        if qr_center is not None and qr_u is not None and qr_v is not None and qr_side > 0:
            # Em mm: QR centro x=19.5, TL fiducial x=43.0 -> dx = 23.5mm, span_w = 74mm (~0.317 * span_w)
            rel_tl = tl - qr_center
            du_tl = float(np.dot(rel_tl, qr_u))
            dv_tl = float(np.dot(rel_tl, qr_v))
            expected_du_tl = avg_w * (23.5 / spec.fid_span_w_mm)
            expected_dv_tl = -avg_w * (14.2 / spec.fid_span_w_mm)
            tl_err = (
                abs(du_tl - expected_du_tl) + abs(dv_tl - expected_dv_tl)
            ) / max(1.0, avg_w)
            if tl_err > 0.45:
                continue
            penalty += tl_err * 1.5

        if penalty < best_score:
            best_score = penalty
            best_quad = quad

    return best_quad


def _evaluate_bubble_fill(warped_gray: np.ndarray, paper_white: float, cx: float, cy: float, r_px: float) -> float:
    """Mede razao de preenchimento no miolo da bolha ignorando a borda circular."""
    h, w = warped_gray.shape[:2]
    inner_r = max(2.5, r_px * 0.72)
    x0 = max(0, int(math.floor(cx - inner_r - 1)))
    x1 = min(w, int(math.ceil(cx + inner_r + 2)))
    y0 = max(0, int(math.floor(cy - inner_r - 1)))
    y1 = min(h, int(math.ceil(cy + inner_r + 2)))
    if x1 <= x0 or y1 <= y0:
        return 0.0

    patch = warped_gray[y0:y1, x0:x1]
    yy, xx = np.ogrid[y0:y1, x0:x1]
    mask = ((xx - cx) ** 2 + (yy - cy) ** 2) <= (inner_r ** 2)
    pixels = patch[mask]
    if pixels.size == 0:
        return 0.0

    dark_thresh = max(85.0, paper_white * 0.62)
    dark_fraction = float(np.mean(pixels < dark_thresh))
    mean_darkness = float(np.clip(1.0 - (float(np.mean(pixels)) / max(100.0, paper_white)), 0.0, 1.0))
    return 0.7 * dark_fraction + 0.3 * mean_darkness


def grade_omr_image(
    image_bytes: bytes,
    qr_hmac_secret: str | None = None,
    tf_scoring_mode_override: str | None = None,
    questions_spec_override: list[dict[str, Any]] | None = None,
    answer_key_override: list[dict[str, Any]] | None = None,
) -> OMRGradeResponse:
    """Executa pipeline completo QR + homografia 4 fiduciais + leitura e avaliacao OMR."""
    warnings: list[str] = []
    img_bgr = _decode_image_bytes(image_bytes)
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

    qr_raw, qr_quad = _detect_qr_code(img_bgr)
    if not qr_raw:
        return OMRGradeResponse(
            success=False,
            qrValid=False,
            qrReason="qr_not_found",
            fiducialsFound=False,
            needsReview=True,
            warnings=["Nao foi possivel localizar ou decodificar o QR Code na imagem."],
        )

    qr_ok, payload, qr_err = verify_qr_payload(qr_raw, secret=qr_hmac_secret or None)
    if not qr_ok or payload is None:
        return OMRGradeResponse(
            success=False,
            qrValid=False,
            qrReason=qr_err or "qr_invalid",
            qrRaw=qr_raw,
            fiducialsFound=False,
            needsReview=True,
            warnings=[f"Assinatura ou formato do QR Code invalido ({qr_err})."],
        )

    variation_code, student, tf_mode, all_questions = _parse_qr_questions_and_meta(
        payload,
        tf_override=tf_scoring_mode_override,
        questions_spec_override=questions_spec_override,
        answer_key_override=answer_key_override,
    )
    job_code = payload.get("jc") or payload.get("jobCode")

    objective_qs = [
        {"order": q["order"], "type": q["type"], "nItems": q["nItems"]}
        for q in all_questions
        if q["type"] in ("mc", "tf")
    ]
    spec = compute_omr_layout(objective_qs)

    candidates = _collect_square_candidates(gray, qr_quad)
    fid_quad = _select_fiducial_quad(candidates, spec, qr_quad)
    if fid_quad is None:
        return OMRGradeResponse(
            success=False,
            variationCode=variation_code,
            jobCode=job_code,
            qrRaw=qr_raw,
            qrValid=True,
            fiducialsFound=False,
            student=student,
            needsReview=True,
            warnings=["QR validado, mas os 4 marcadores fiduciais OMR nao foram detectados com seguranca."],
        )

    warp_w = int(round(spec.fid_span_w_mm * PX_PER_MM))
    warp_h = int(round(spec.fid_span_h_mm * PX_PER_MM))
    dst_quad = np.array(
        [[0.0, 0.0], [float(warp_w), 0.0], [float(warp_w), float(warp_h)], [0.0, float(warp_h)]],
        dtype=np.float32,
    )
    matrix = cv2.getPerspectiveTransform(fid_quad, dst_quad)
    warped_bgr = cv2.warpPerspective(img_bgr, matrix, (warp_w, warp_h), flags=cv2.INTER_CUBIC)
    warped_gray = cv2.cvtColor(warped_bgr, cv2.COLOR_BGR2GRAY)
    paper_white = float(np.percentile(warped_gray, 90))

    # Amostragem por linha geometrica (mc e tf sub-itens)
    row_results: dict[tuple[int, int], tuple[list[float], list[int]]] = {}
    fill_threshold = 0.32
    ambiguous_margin = 0.22

    for row in spec.rows:
        ratios: list[float] = []
        for b in row.bubbles:
            cx = b.u * warp_w
            cy = b.v * warp_h
            r_px = b.r_u * warp_w
            ratios.append(_evaluate_bubble_fill(warped_gray, paper_white, cx, cy, r_px))

        above = [i for i, val in enumerate(ratios) if val >= fill_threshold]
        if len(above) >= 2:
            sorted_vals = sorted(ratios, reverse=True)
            if sorted_vals[0] - sorted_vals[1] >= ambiguous_margin:
                above = [int(np.argmax(ratios))]
        row_results[(row.question_order, row.sub_item_index)] = (ratios, above)

    # Avaliacao por questao + anotacao auditavel
    annotated = warped_bgr.copy()
    grades: list[OMRQuestionGrade] = []
    obj_score = 0.0
    max_obj_score = 0.0
    any_review = False

    rows_by_key = {(r.question_order, r.sub_item_index): r for r in spec.rows}

    for q in all_questions:
        order = q["order"]
        qtype = q["type"]
        max_pts = float(q["points"])
        expected = q["expected"]

        if qtype == "open":
            grades.append(
                OMRQuestionGrade(
                    order=order,
                    type="open",
                    status="open",
                    maxPoints=max_pts,
                    earnedPoints=0.0,
                    isCorrect=False,
                    needsReview=True,
                )
            )
            any_review = True
            continue

        max_obj_score += max_pts

        if qtype == "mc":
            ratios, marked = row_results.get((order, 0), ([], []))
            row_spec = rows_by_key.get((order, 0))
            if len(marked) == 0:
                status = "blank"
                earned = 0.0
                is_corr = False
                needs_rev = True
            elif len(marked) == 1:
                status = "marked_single"
                is_corr = isinstance(expected, int) and marked[0] == expected
                earned = max_pts if is_corr else 0.0
                needs_rev = False
            else:
                status = "multiple_marked"
                earned = 0.0
                is_corr = False
                needs_rev = True

            if row_spec is not None:
                for b_idx, b in enumerate(row_spec.bubbles):
                    pt = (int(round(b.u * warp_w)), int(round(b.v * warp_h)))
                    rad = max(8, int(round(b.r_u * warp_w * 1.05)))
                    if b_idx in marked:
                        color = (0, 175, 0) if (is_corr and b_idx == expected) else (0, 0, 225)
                        cv2.circle(annotated, pt, rad, color, 2)
                    if not is_corr and isinstance(expected, int) and b_idx == expected:
                        cv2.circle(annotated, pt, rad + 4, (220, 110, 0), 2)

            obj_score += earned
            any_review = any_review or needs_rev
            grades.append(
                OMRQuestionGrade(
                    order=order,
                    type="mc",
                    status=status,
                    selectedIndices=marked,
                    maxPoints=max_pts,
                    earnedPoints=round(earned, 2),
                    isCorrect=is_corr,
                    needsReview=needs_rev,
                    fillRatios=[round(r, 4) for r in ratios],
                )
            )
            continue

        # Questao Verdadeiro / Falso (cada item tem bolhas [0: V("T"), 1: F("F")])
        n_items = int(q["nItems"])
        exp_list: list[str] = []
        if isinstance(expected, list):
            for val in expected:
                if isinstance(val, bool):
                    exp_list.append("T" if val else "F")
                elif isinstance(val, int):
                    exp_list.append("T" if val == 1 else "F")
                else:
                    exp_list.append("T" if str(val).upper() in ("T", "V", "1", "TRUE") else "F")

        tf_marks: list[str] = []
        flat_ratios: list[float] = []
        correct_items = 0
        has_blank = False
        has_multi = False

        for sub in range(n_items):
            ratios, marked = row_results.get((order, sub), ([], []))
            flat_ratios.extend(round(r, 4) for r in ratios)
            row_spec = rows_by_key.get((order, sub))
            exp_val = exp_list[sub] if sub < len(exp_list) else None

            if len(marked) == 0:
                mark_str = "blank"
                has_blank = True
            elif len(marked) == 1:
                mark_str = "T" if marked[0] == 0 else "F"
            else:
                mark_str = "multiple_marked"
                has_multi = True
            tf_marks.append(mark_str)

            item_ok = exp_val is not None and mark_str == exp_val
            if item_ok:
                correct_items += 1

            if row_spec is not None:
                for b_idx, b in enumerate(row_spec.bubbles):
                    pt = (int(round(b.u * warp_w)), int(round(b.v * warp_h)))
                    rad = max(8, int(round(b.r_u * warp_w * 1.05)))
                    if b_idx in marked:
                        color = (0, 175, 0) if item_ok else (0, 0, 225)
                        cv2.circle(annotated, pt, rad, color, 2)
                    exp_idx = 0 if exp_val == "T" else (1 if exp_val == "F" else -1)
                    if not item_ok and b_idx == exp_idx:
                        cv2.circle(annotated, pt, rad + 4, (220, 110, 0), 2)

        if has_multi:
            status = "multiple_marked"
        elif has_blank and correct_items == 0:
            status = "blank"
        else:
            status = "marked_single"

        if tf_mode == "all_or_nothing":
            earned = max_pts if (correct_items == n_items and not has_multi and not has_blank) else 0.0
        else:
            earned = (max_pts * correct_items / max(1, n_items))

        is_corr = correct_items == n_items and not has_multi
        needs_rev = has_multi or has_blank
        obj_score += earned
        any_review = any_review or needs_rev

        grades.append(
            OMRQuestionGrade(
                order=order,
                type="tf",
                status=status,
                tfMarks=tf_marks,  # type: ignore[arg-type]
                maxPoints=max_pts,
                earnedPoints=round(earned, 2),
                isCorrect=is_corr,
                needsReview=needs_rev,
                fillRatios=flat_ratios,
            )
        )

    ok_enc, jpg_buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 86])
    annotated_b64 = base64.b64encode(jpg_buf.tobytes()).decode("ascii") if ok_enc else None

    return OMRGradeResponse(
        success=True,
        variationCode=variation_code,
        jobCode=job_code,
        qrRaw=qr_raw,
        qrValid=True,
        fiducialsFound=True,
        student=student,
        objectiveScore=round(obj_score, 2),
        maxObjectiveScore=round(max_obj_score, 2),
        needsReview=any_review,
        questions=grades,
        annotatedImageBase64=annotated_b64,
        warnings=warnings,
    )
