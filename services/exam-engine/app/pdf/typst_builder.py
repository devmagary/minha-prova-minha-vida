from __future__ import annotations

import base64
import io
import os
import tempfile
from datetime import datetime
import typst
from pypdf import PdfReader, PdfWriter

from app.models import AnswerSheetOnlyRequest, ExamCompileRequest, HeaderConfig, LayoutConfig
from app.pdf.omr_geometry import normalize_omr_questions, render_omr_block_svg
from app.pdf.richtext_to_typst import escape_typst_text, tiptap_or_text_to_typst


PAPER_MAP = {
    "a4": "a4",
    "letter": "us-letter",
    "legal": "us-legal",
    "a5": "a5",
}

FONT_MAP = {
    "latin_modern": '("New Computer Modern", "Latin Modern Roman", "Libertinus Serif", "Times New Roman")',
    "inter": '("Inter", "Segoe UI", "Liberation Sans", "Arial")',
    "times": '("Liberation Serif", "Times New Roman", "Libertinus Serif")',
    "arial": '("Liberation Sans", "Arial", "Segoe UI")',
    "atkinson": '("Atkinson Hyperlegible", "Segoe UI", "Liberation Sans", "Arial")',
}

LABELS_I18N = {
    "pt-BR": {
        "professor": "Professor(a)",
        "discipline": "Disciplina",
        "course": "Curso",
        "student": "Aluno(a)",
        "enrollment": "Matrícula",
        "class": "Turma",
        "date": "Data",
        "score": "Nota",
        "instructions": "Instruções",
        "omr_hint": "Marque o gabarito preenchendo completamente o círculo da alternativa.",
        "check_at": "Confira seu resultado em",
        "page": "Página",
        "of": "de",
        "question_prefix": "Q.",
        "cut_here": "Cartão-Resposta",
    },
    "en": {
        "professor": "Teacher",
        "discipline": "Subject",
        "course": "Course",
        "student": "Student",
        "enrollment": "Student ID",
        "class": "Class",
        "date": "Date",
        "score": "Score",
        "instructions": "Instructions",
        "omr_hint": "Fill each bubble completely with dark blue or black ink.",
        "check_at": "Check your result at",
        "page": "Page",
        "of": "of",
        "question_prefix": "Q.",
        "cut_here": "Answer Sheet",
    },
    "es": {
        "professor": "Profesor(a)",
        "discipline": "Asignatura",
        "course": "Curso",
        "student": "Estudiante",
        "enrollment": "Matrícula",
        "class": "Grupo",
        "date": "Fecha",
        "score": "Nota",
        "instructions": "Instrucciones",
        "omr_hint": "Rellene completamente el círculo de cada alternativa.",
        "check_at": "Consulte su resultado en",
        "page": "Página",
        "of": "de",
        "question_prefix": "P.",
        "cut_here": "Hoja de Respuestas",
    },
}

LETTERS = ["a", "b", "c", "d", "e", "f", "g", "h"]


def _save_base64_asset(data_uri_or_b64: str | None, workdir: str, prefix: str) -> str | None:
    if not data_uri_or_b64:
        return None
    raw = data_uri_or_b64
    ext = "png"
    if raw.startswith("data:image/"):
        header, _, b64_part = raw.partition(",")
        if "jpeg" in header or "jpg" in header:
            ext = "jpg"
        elif "svg" in header:
            ext = "svg"
        raw = b64_part
    filename = f"{prefix}.{ext}"
    with open(os.path.join(workdir, filename), "wb") as f:
        f.write(base64.b64decode(raw))
    return filename


def _build_header_typst(
    header: HeaderConfig,
    exam_title: str,
    total_score: float,
    layout: LayoutConfig,
    student_name: str | None,
    student_code: str | None,
    workdir: str,
    idx: int,
) -> str:
    t = LABELS_I18N[layout.examLanguage]
    custom_img = _save_base64_asset(header.customHeaderBase64, workdir, f"custom_hdr_{idx}")
    if custom_img:
        parts = [f'#block(width: 100%, below: 0.45em)[#image("{custom_img}", width: 100%)]']
        if student_name:
            parts.append(
                f'#text(size: 0.9em)[*{t["student"]}:* {escape_typst_text(student_name)}  #h(1fr) *{t["enrollment"]}:* {escape_typst_text(student_code or "")}]'
            )
        return "\n".join(parts)

    logo_file = _save_base64_asset(header.logoBase64, workdir, f"logo_{idx}")
    compact = layout.compactHeader or layout.preset == "ultra_compact"

    student_val = escape_typst_text(student_name) if student_name else "#box(width: 1fr, line(length: 100%, stroke: 0.5pt))"
    code_val = escape_typst_text(student_code) if student_code else "#box(width: 2.6cm, line(length: 100%, stroke: 0.5pt))"
    class_val = escape_typst_text(header.className) if header.className else "#box(width: 2.0cm, line(length: 100%, stroke: 0.5pt))"
    date_val = escape_typst_text(header.dateLabel) if header.dateLabel else "\\_\\_ / \\_\\_ / \\_\\_\\_\\_"

    if compact:
        inst_part = f"*{escape_typst_text(header.institution)}* — " if header.institution else ""
        disc_part = f" | {escape_typst_text(header.discipline)}" if header.discipline else ""
        prof_part = f" | {t['professor']}: {escape_typst_text(header.professor)}" if header.professor else ""
        instr_part = (
            f"\n#v(0.2em)#text(size: 0.85em)[*{t['instructions']}:* {escape_typst_text(header.instructions)}]"
            if header.instructions
            else ""
        )
        return f"""
#block(width: 100%, stroke: 0.6pt + luma(140), inset: 4.5pt, radius: 2pt, below: 0.55em)[
  #text(size: 0.92em)[{inst_part}*{escape_typst_text(exam_title)}*{disc_part}{prof_part} #h(1fr) *{t["score"]}: {total_score:.2f}*]
  #v(0.25em)
  #grid(
    columns: (1fr, auto, auto, auto),
    column-gutter: 6pt,
    [*{t["student"]}:* {student_val}],
    [*{t["enrollment"]}:* {code_val}],
    [*{t["class"]}:* {class_val}],
    [*{t["date"]}:* {date_val}],
  ){instr_part}
]
"""

    logo_cell = f'#image("{logo_file}", width: 1.5cm)' if logo_file else ""
    instr_block = (
        f'#v(0.35em)#block(width: 100%, stroke: 0.5pt + luma(170), inset: 4pt, radius: 2pt)[#text(size: 0.9em)[*{t["instructions"]}:* {escape_typst_text(header.instructions)}]]'
        if header.instructions
        else ""
    )
    meta_lines = []
    if header.institution:
        meta_lines.append(f"#strong[{escape_typst_text(header.institution)}]")
    if header.department or header.course:
        meta_lines.append(escape_typst_text(" — ".join(p for p in [header.department, header.course] if p)))
    meta_lines.append(f"*{escape_typst_text(exam_title)}*")
    if header.discipline or header.professor:
        sub = []
        if header.discipline:
            sub.append(f"*{t['discipline']}:* {escape_typst_text(header.discipline)}")
        if header.professor:
            sub.append(f"*{t['professor']}:* {escape_typst_text(header.professor)}")
        meta_lines.append("  |  ".join(sub))

    header_body = " \\\n".join(meta_lines)

    return f"""
#block(width: 100%, stroke: 0.7pt + luma(120), inset: 7pt, radius: 3pt, below: 0.7em)[
  #grid(
    columns: ({"1.7cm, " if logo_file else ""}1fr, 2.5cm),
    column-gutter: 8pt,
    {f"[{logo_cell}]," if logo_file else ""}
    [{header_body}],
    [#align(center + top)[#box(width: 100%, stroke: 0.6pt + luma(120), inset: 5pt)[*{t["score"]}* #v(0.8em) #text(size: 0.85em)[\\/ {total_score:.2f}]]]],
  )
  #v(0.45em)
  #grid(
    columns: (1fr, auto, auto, auto),
    column-gutter: 8pt,
    [*{t["student"]}:* {student_val}],
    [*{t["enrollment"]}:* {code_val}],
    [*{t["class"]}:* {class_val}],
    [*{t["date"]}:* {date_val}],
  )
  {instr_block}
]
"""


def _render_question_typst(q_dict: dict, layout: LayoutConfig, workdir: str) -> str:
    t = LABELS_I18N[layout.examLanguage]
    order = int(q_dict["order"])
    points = float(q_dict.get("points", 1.0))
    qtype = q_dict["type"]
    stem = tiptap_or_text_to_typst(q_dict.get("stemDoc"), q_dict.get("stemText") or "", workdir)

    lines: list[str] = [
        f'#block(breakable: false, below: {"0.55em" if layout.preset == "ultra_compact" else "0.85em"})[',
        f'  *{t["question_prefix"]}{order} ({points:.2f})* — {stem}',
    ]

    opts = q_dict.get("options") or []
    if qtype == "mc" and opts:
        lines.append("  #v(0.25em)")
        for idx, opt in enumerate(opts):
            letter = LETTERS[idx] if idx < len(LETTERS) else str(idx + 1)
            opt_txt = tiptap_or_text_to_typst(opt.get("doc"), opt.get("text") or "", workdir)
            lines.append(f"  {letter}) {opt_txt} \\")
    elif qtype == "tf" and opts:
        lines.append("  #v(0.25em)")
        for idx, opt in enumerate(opts):
            letter = LETTERS[idx] if idx < len(LETTERS) else str(idx + 1)
            opt_txt = tiptap_or_text_to_typst(opt.get("doc"), opt.get("text") or "", workdir)
            lines.append(f"  ( ) *{letter})* {opt_txt} \\")
    elif qtype == "open":
        disc_lines = int(q_dict.get("discursiveLines") or 0)
        draw_lines = int(q_dict.get("drawingBoxLines") or 0)
        if disc_lines > 0:
            lines.append("  #v(0.3em)")
            for _ in range(disc_lines):
                lines.append("  #line(length: 100%, stroke: 0.4pt + luma(160)) #v(0.85em)")
        if draw_lines > 0:
            box_h_cm = max(1.0, draw_lines * 0.45)
            lines.append(
                f'  #v(0.3em)#box(width: 100%, height: {box_h_cm:.2f}cm, stroke: 0.5pt + luma(160), radius: 2pt)[]'
            )

    lines.append("]")
    return "\n".join(lines)


def _page_preamble(
    layout: LayoutConfig,
    watermark_mode: str = "none",
    watermark_label: str | None = None,
) -> str:
    paper = PAPER_MAP[layout.paperSize]
    font_tuple = FONT_MAP[layout.fontFamily]
    m = layout.marginsCm
    wm_bg = ""
    if watermark_mode != "none":
        stamp = watermark_label or f"USO EDUCACIONAL GRATUITO · {datetime.now().strftime('%Y-%m-%d %Hh')}"
        wm_escaped = escape_typst_text(stamp)
        wm_bg = f"""
  background: rotate(-32deg)[#text(size: 22pt, weight: "bold", fill: luma(224))[{wm_escaped}]],"""
    return f"""
#set page(
  paper: "{paper}",
  margin: (top: {m.top}cm, right: {m.right}cm, bottom: {m.bottom}cm, left: {m.left}cm),{wm_bg}
  footer: context {{
    let p = counter(page).display()
    let tot = counter(page).final().first()
    text(size: 7.5pt, fill: luma(110))[
      #h(1fr) {LABELS_I18N[layout.examLanguage]["page"]} #p {LABELS_I18N[layout.examLanguage]["of"]} #tot #h(1fr)
    ]
  }},
)
#set text(font: {font_tuple}, size: {layout.fontSizePt}pt, lang: "{"pt" if layout.examLanguage == "pt-BR" else layout.examLanguage}")
#set par(leading: {max(0.35, layout.lineHeight - 0.65):.2f}em, justify: false)
"""


def _compile_blank_verso_page(layout: LayoutConfig, workdir: str) -> PdfReader:
    paper = PAPER_MAP[layout.paperSize]
    font_tuple = FONT_MAP[layout.fontFamily]
    verso_typ = os.path.join(workdir, "blank_verso.typ")
    with open(verso_typ, "w", encoding="utf-8") as vf:
        vf.write(
            f"""
#set page(paper: "{paper}", footer: none, header: none)
#set text(font: {font_tuple}, size: 8pt, fill: luma(160))
#place(center + horizon)[— Verso em branco para impressão frente e verso —]
"""
        )
    v_bytes = typst.compile(verso_typ)
    return PdfReader(io.BytesIO(v_bytes))


def _compile_single_variation(
    req: ExamCompileRequest,
    var,
    v_idx: int,
    workdir: str,
) -> tuple[bytes, int]:
    layout = req.layout
    t = LABELS_I18N[layout.examLanguage]
    doc_parts: list[str] = [_page_preamble(layout, req.watermarkMode, req.watermarkLabel)]

    st_name = var.student.name if var.student else None
    st_code = var.student.code if var.student else None
    header_typst = _build_header_typst(
        header=req.header,
        exam_title=req.examTitle,
        total_score=req.totalScore,
        layout=layout,
        student_name=st_name,
        student_code=st_code,
        workdir=workdir,
        idx=v_idx,
    )

    q_dicts = [q.model_dump() for q in var.questions]
    obj_qs = normalize_omr_questions(q_dicts)

    qr_text = var.qrText or f"{req.resultPortalUrl}?code={var.variationCode}"
    omr_svg, _ = render_omr_block_svg(
        variation_code=var.variationCode,
        qr_text=qr_text,
        objective_questions=obj_qs,
        instruction_text=t["omr_hint"],
        student_label=st_name,
    )
    svg_name = f"omr_{v_idx}.svg"
    with open(os.path.join(workdir, svg_name), "w", encoding="utf-8") as sf:
        sf.write(omr_svg)

    omr_block_typst = f"""
#block(breakable: false, width: 100%, above: 0.6em, below: 0.5em)[
  #align(center)[#image("{svg_name}", width: 100%)]
  #align(center)[#text(size: 7.5pt, fill: luma(90))[{t["check_at"]}: {escape_typst_text(req.resultPortalUrl)}?code={escape_typst_text(var.variationCode)}]]
]
"""

    rendered_questions = "\n".join(_render_question_typst(qd, layout, workdir) for qd in q_dicts)
    if layout.columns == 2:
        questions_section = f"""
#columns(2, gutter: {layout.columnGapCm}cm)[
  {rendered_questions}
]
"""
    else:
        questions_section = rendered_questions

    doc_parts.append(header_typst)

    if layout.answerSheetPosition == "first_page":
        if obj_qs:
            doc_parts.append(omr_block_typst)
        doc_parts.append(questions_section)
    elif layout.answerSheetPosition == "separate_sheet":
        doc_parts.append(questions_section)
        if obj_qs:
            doc_parts.append("#pagebreak()")
            doc_parts.append(
                f'#text(size: 1.05em)[*{escape_typst_text(req.examTitle)}* — {t["cut_here"]} ({escape_typst_text(var.variationCode)})]'
            )
            if st_name:
                doc_parts.append(f' \\\n*{t["student"]}:* {escape_typst_text(st_name)} ({escape_typst_text(st_code or "")})')
            doc_parts.append(omr_block_typst)
    else:
        doc_parts.append(questions_section)
        if obj_qs:
            doc_parts.append(omr_block_typst)

    var_typ_path = os.path.join(workdir, f"exam_{v_idx}.typ")
    with open(var_typ_path, "w", encoding="utf-8") as tf:
        tf.write("\n".join(doc_parts))

    pdf_bytes = typst.compile(var_typ_path)
    if pdf_bytes is None:
        raise RuntimeError("Typst retornou PDF vazio")
    reader = PdfReader(io.BytesIO(pdf_bytes))
    return pdf_bytes, len(reader.pages)


def compile_exam_pdf(req: ExamCompileRequest) -> tuple[bytes, int]:
    """Compila variacoes com numeracao isolada por prova e duplex par."""
    layout = req.layout
    with tempfile.TemporaryDirectory(prefix="mpmv_pdf_") as workdir:
        if req.pageNumberingPerVariation:
            writer = PdfWriter()
            verso_reader: PdfReader | None = None
            for v_idx, var in enumerate(req.variations):
                v_bytes, v_pages = _compile_single_variation(req, var, v_idx, workdir)
                v_reader = PdfReader(io.BytesIO(v_bytes))
                for p in v_reader.pages:
                    writer.add_page(p)
                if layout.duplex and (v_pages % 2 == 1):
                    if verso_reader is None:
                        verso_reader = _compile_blank_verso_page(layout, workdir)
                    writer.add_page(verso_reader.pages[0])
            out_buf = io.BytesIO()
            writer.write(out_buf)
            merged_bytes = out_buf.getvalue()
            return merged_bytes, len(writer.pages)

        # Fallback legado: compilacao unica com contagem global
        t = LABELS_I18N[layout.examLanguage]
        doc_parts: list[str] = [_page_preamble(layout, req.watermarkMode, req.watermarkLabel)]
        for v_idx, var in enumerate(req.variations):
            if v_idx > 0:
                doc_parts.append('#pagebreak(to: "odd")' if layout.duplex else "#pagebreak()")
            v_bytes, _ = _compile_single_variation(req, var, v_idx, workdir)
            # Nao usado em modo legado; mantendo apenas compilacao por bloco
        main_typ_path = os.path.join(workdir, "exam_0.typ")
        pdf_bytes = typst.compile(main_typ_path)
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return pdf_bytes, len(reader.pages)


def compile_answer_sheets_only_pdf(req: AnswerSheetOnlyRequest) -> tuple[bytes, int]:
    """Gera PDF modo 'So Gabarito' com 1, 2 ou 4 cartoes por pagina."""
    layout = req.layout
    t = LABELS_I18N[layout.examLanguage]
    per_page = layout.answerSheetsPerPage
    obj_qs = normalize_omr_questions([q.model_dump() for q in req.questionsSpec])

    with tempfile.TemporaryDirectory(prefix="mpmv_sheet_") as workdir:
        doc_parts: list[str] = [_page_preamble(layout, req.watermarkMode, req.watermarkLabel)]
        cards_typst: list[str] = []
        custom_hdr_file = _save_base64_asset(req.header.customHeaderBase64, workdir, "sheet_custom_hdr")

        for idx, var in enumerate(req.variations):
            qr_text = var.qrText or var.variationCode
            st_name = var.student.name if var.student else None
            st_code = var.student.code if var.student else None
            omr_svg, _ = render_omr_block_svg(
                variation_code=var.variationCode,
                qr_text=qr_text,
                objective_questions=obj_qs,
                instruction_text=req.instructions or t["omr_hint"],
                student_label=st_name,
            )
            svg_name = f"sheet_{idx}.svg"
            with open(os.path.join(workdir, svg_name), "w", encoding="utf-8") as sf:
                sf.write(omr_svg)

            student_line = (
                f'*{t["student"]}:* {escape_typst_text(st_name)} ({escape_typst_text(st_code or "")})'
                if st_name
                else f'*{t["student"]}:* #box(width: 1fr, line(length: 100%, stroke: 0.4pt))  *{t["enrollment"]}:* #box(width: 2.2cm, line(length: 100%, stroke: 0.4pt))'
            )

            hdr_img_typst = (
                f'#align(center)[#image("{custom_hdr_file}", width: 100%, height: 1.3cm, fit: "contain")]\n  #v(0.15em)'
                if custom_hdr_file
                else ""
            )

            card = f"""
#block(width: 100%, stroke: (paint: luma(150), thickness: 0.6pt, dash: "dashed"), inset: 6pt, radius: 3pt)[
  {hdr_img_typst}
  #text(size: 0.9em)[*{escape_typst_text(req.examTitle)}* #h(1fr) {t["cut_here"]}: {escape_typst_text(var.variationCode)}]
  #v(0.2em)
  #text(size: 0.8em)[{student_line}]
  #v(0.25em)
  #align(center)[#image("{svg_name}", width: 100%)]
]
"""
            cards_typst.append(card)

        cols = 2 if per_page == 4 else 1
        for start in range(0, len(cards_typst), per_page):
            if start > 0:
                doc_parts.append("#pagebreak()")
            chunk = cards_typst[start : start + per_page]
            inner = ",\n".join(f"[{c}]" for c in chunk)
            doc_parts.append(
                f"#grid(columns: ({', '.join(['1fr'] * cols)}), gutter: 8pt, {inner})"
            )

        main_typ_path = os.path.join(workdir, "sheets.typ")
        with open(main_typ_path, "w", encoding="utf-8") as tf:
            tf.write("\n".join(doc_parts))

        pdf_bytes = typst.compile(main_typ_path)
        if pdf_bytes is None:
            raise RuntimeError("Typst retornou PDF vazio para So Gabarito")
        reader = PdfReader(__import__("io").BytesIO(pdf_bytes))
        return pdf_bytes, len(reader.pages)
