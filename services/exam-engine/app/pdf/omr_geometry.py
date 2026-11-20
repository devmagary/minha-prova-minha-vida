from __future__ import annotations

import base64
from dataclasses import dataclass
from io import BytesIO
from typing import Iterable
import qrcode


LABELS_MC = ["a", "b", "c", "d", "e", "f", "g", "h"]


@dataclass(frozen=True)
class BubbleCoord:
    label: str
    u: float  # normalized X in [0, 1] between left & right fiducial centers
    v: float  # normalized Y in [0, 1] between top & bottom fiducial centers
    r_u: float
    r_v: float


@dataclass(frozen=True)
class OmrRowSpec:
    question_order: int
    question_type: str  # "mc" | "tf"
    sub_item_index: int  # 0 for mc, 0..k-1 for tf
    row_label: str
    bubbles: list[BubbleCoord]


@dataclass(frozen=True)
class OmrLayoutSpec:
    card_w_mm: float
    card_h_mm: float
    fid_ox_mm: float
    fid_oy_mm: float
    fid_span_w_mm: float
    fid_span_h_mm: float
    fid_size_mm: float
    aspect_ratio: float  # fid_span_w_mm / fid_span_h_mm
    rows: list[OmrRowSpec]


def normalize_omr_questions(questions: Iterable[dict]) -> list[dict]:
    """Extrai somente questoes objetivas (mc e tf) preservando ordem real."""
    out: list[dict] = []
    for q in questions:
        qtype = q.get("type")
        if qtype not in ("mc", "tf"):
            continue
        n_items = q.get("nItems")
        if n_items is None:
            opts = q.get("options") or []
            n_items = len(opts)
        if qtype == "mc":
            n_items = max(2, min(8, int(n_items or 5)))
        else:
            n_items = max(1, min(8, int(n_items or 2)))
        out.append({
            "order": int(q["order"]),
            "type": qtype,
            "nItems": n_items,
        })
    return out


def compute_omr_layout(objective_questions: list[dict]) -> OmrLayoutSpec:
    """Fonte unica de verdade geometrica compartilhada entre Typst PDF e OpenCV OMR."""
    fid_size_mm = 5.0
    fid_ox_mm = 43.0
    fid_oy_mm = 6.8
    fid_span_w_mm = 74.0

    flat_rows: list[tuple[int, str, int, str, list[str]]] = []
    for q in objective_questions:
        order = q["order"]
        qtype = q["type"]
        n_items = q["nItems"]
        if qtype == "mc":
            flat_rows.append((order, "mc", 0, f"Q.{order}:", LABELS_MC[:n_items]))
        else:
            for sub in range(n_items):
                flat_rows.append((order, "tf", sub, f"Q.{order}{LABELS_MC[sub]}:", ["V", "F"]))

    total_rows = max(1, len(flat_rows))
    row_pitch_mm = 5.2 if total_rows <= 16 else 4.5
    pad_top_mm = 9.0
    pad_bottom_mm = 6.5

    fid_span_h_mm = max(29.0, pad_top_mm + total_rows * row_pitch_mm + pad_bottom_mm)
    card_w_mm = fid_ox_mm + fid_span_w_mm + 5.5  # 122.5 mm
    card_h_mm = max(44.0, fid_oy_mm + fid_span_h_mm + 5.5)

    bubble_r_mm = 1.62 if total_rows <= 16 else 1.48
    x_start_rel = 18.8
    col_step_mm = 6.8

    rows: list[OmrRowSpec] = []
    for r_idx, (order, qtype, sub_idx, row_label, labels) in enumerate(flat_rows):
        y_rel = pad_top_mm + (r_idx + 0.5) * row_pitch_mm
        v = y_rel / fid_span_h_mm
        bubbles: list[BubbleCoord] = []
        for c_idx, lbl in enumerate(labels):
            x_rel = x_start_rel + c_idx * col_step_mm
            bubbles.append(
                BubbleCoord(
                    label=lbl,
                    u=x_rel / fid_span_w_mm,
                    v=v,
                    r_u=bubble_r_mm / fid_span_w_mm,
                    r_v=bubble_r_mm / fid_span_h_mm,
                )
            )
        rows.append(
            OmrRowSpec(
                question_order=order,
                question_type=qtype,
                sub_item_index=sub_idx,
                row_label=row_label,
                bubbles=bubbles,
            )
        )

    return OmrLayoutSpec(
        card_w_mm=card_w_mm,
        card_h_mm=card_h_mm,
        fid_ox_mm=fid_ox_mm,
        fid_oy_mm=fid_oy_mm,
        fid_span_w_mm=fid_span_w_mm,
        fid_span_h_mm=fid_span_h_mm,
        fid_size_mm=fid_size_mm,
        aspect_ratio=fid_span_w_mm / fid_span_h_mm,
        rows=rows,
    )


def _generate_qr_svg_path(qr_text: str) -> tuple[int, str]:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=1,
        border=2,
    )
    qr.add_data(qr_text)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    dim = len(matrix)
    rects: list[str] = []
    for r, row in enumerate(matrix):
        for c, val in enumerate(row):
            if val:
                rects.append(f"M{c},{r}h1v1h-1z")
    return dim, "".join(rects)


def _xml_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def render_omr_block_svg(
    variation_code: str,
    qr_text: str,
    objective_questions: list[dict],
    instruction_text: str = "Preencha completamente o circulo correspondente a alternativa.",
    student_label: str | None = None,
) -> tuple[str, OmrLayoutSpec]:
    """Gera SVG vetorial em mm com QR Code, 4 fiduciais OMR e bolhas alinhadas."""
    spec = compute_omr_layout(objective_questions)
    qr_dim, qr_path = _generate_qr_svg_path(qr_text)

    w = spec.card_w_mm
    h = spec.card_h_mm
    ox = spec.fid_ox_mm
    oy = spec.fid_oy_mm
    sw = spec.fid_span_w_mm
    sh = spec.fid_span_h_mm
    half_fid = spec.fid_size_mm / 2.0

    # QR na esquerda (30mm x 30mm) com margem limpa longe dos fiduciais
    qr_box_mm = 31.0
    qr_x = 4.0
    qr_y = 5.5
    qr_scale = qr_box_mm / float(qr_dim)

    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.2f}mm" height="{h:.2f}mm" viewBox="0 0 {w:.2f} {h:.2f}">',
        f'<rect x="0.2" y="0.2" width="{w - 0.4:.2f}" height="{h - 0.4:.2f}" rx="1.2" fill="#ffffff" stroke="#333333" stroke-width="0.35"/>',
        # QR Code vetorial nitido
        f'<rect x="{qr_x:.2f}" y="{qr_y:.2f}" width="{qr_box_mm:.2f}" height="{qr_box_mm:.2f}" fill="#ffffff"/>',
        f'<g transform="translate({qr_x:.3f},{qr_y:.3f}) scale({qr_scale:.5f})">',
        f'<path d="{qr_path}" fill="#000000"/>',
        "</g>",
        f'<text x="{qr_x + qr_box_mm / 2:.2f}" y="{qr_y + qr_box_mm + 3.4:.2f}" font-family="sans-serif" font-size="2.3" font-weight="bold" text-anchor="middle" fill="#111111">Prova: {_xml_escape(variation_code)}</text>',
    ]

    if student_label:
        parts.append(
            f'<text x="{qr_x + qr_box_mm / 2:.2f}" y="{qr_y + qr_box_mm + 6.2:.2f}" font-family="sans-serif" font-size="1.9" text-anchor="middle" fill="#444444">{_xml_escape(student_label[:26])}</text>'
        )

    # Instrucao discreta acima do box OMR (sem invadir quiet zone dos fiduciais)
    parts.append(
        f'<text x="{ox + sw / 2:.2f}" y="{oy - 3.6:.2f}" font-family="sans-serif" font-size="2.0" text-anchor="middle" fill="#333333">{_xml_escape(instruction_text[:72])}</text>'
    )

    # 4 Marcadores fiduciais quadrados pretos (TL, TR, BL, BR)
    for fx, fy in ((ox, oy), (ox + sw, oy), (ox, oy + sh), (ox + sw, oy + sh)):
        parts.append(
            f'<rect x="{fx - half_fid:.2f}" y="{fy - half_fid:.2f}" width="{spec.fid_size_mm:.2f}" height="{spec.fid_size_mm:.2f}" fill="#000000"/>'
        )

    # Desenhar linhas e bolhas usando exatamente as coordenadas normalizadas (u, v)
    if spec.rows:
        for row in spec.rows:
            if not row.bubbles:
                continue
            y_mm = oy + row.bubbles[0].v * sh
            parts.append(
                f'<text x="{ox + 14.5:.2f}" y="{y_mm + 0.85:.2f}" font-family="sans-serif" font-size="2.4" font-weight="bold" text-anchor="end" fill="#111111">{_xml_escape(row.row_label)}</text>'
            )
            for b in row.bubbles:
                x_mm = ox + b.u * sw
                r_mm = b.r_u * sw
                parts.append(
                    f'<circle cx="{x_mm:.2f}" cy="{y_mm:.2f}" r="{r_mm:.2f}" fill="#ffffff" stroke="#333333" stroke-width="0.28"/>'
                )
                parts.append(
                    f'<text x="{x_mm:.2f}" y="{y_mm + 0.72:.2f}" font-family="sans-serif" font-size="1.85" text-anchor="middle" fill="#888888">{_xml_escape(b.label)}</text>'
                )

    parts.append("</svg>")
    return "\n".join(parts), spec
