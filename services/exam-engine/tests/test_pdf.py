import io
import os
import sys

import pypdfium2 as pdfium
from fastapi.testclient import TestClient
from pypdf import PdfReader

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from app.models import (
    AnswerSheetOnlyRequest,
    AnswerSheetQuestionSpec,
    ExamCompileRequest,
    HeaderConfig,
    LayoutConfig,
    MarginsCm,
    QuestionOptionModel,
    StudentInfoModel,
    VariationInputModel,
    VariationQuestionModel,
)
from app.pdf.typst_builder import compile_exam_pdf


def _sample_questions() -> list[VariationQuestionModel]:
    return [
        VariationQuestionModel(
            order=1,
            questionId="q1",
            type="mc",
            points=3.0,
            stemText="Resolva a equação $2x + 6 = 14$ e encontre $\\frac{x^2}{2}$:",
            options=[
                QuestionOptionModel(id="a", text="$x = 4$ e $\\frac{16}{2} = 8$", isCorrect=True),
                QuestionOptionModel(id="b", text="$x = 3$", isCorrect=False),
                QuestionOptionModel(id="c", text="$x = 5$", isCorrect=False),
                QuestionOptionModel(id="d", text="$x = 7$", isCorrect=False),
                QuestionOptionModel(id="e", text="$x = 10$", isCorrect=False),
            ],
        ),
        VariationQuestionModel(
            order=2,
            questionId="q2",
            type="tf",
            points=4.0,
            stemText="Julgue os itens sobre geometria plana:",
            options=[
                QuestionOptionModel(id="1", text="A soma dos ângulos internos de um triângulo é $180^\\circ$.", isCorrect=True),
                QuestionOptionModel(id="2", text="Todo retângulo é um quadrado.", isCorrect=False),
            ],
        ),
        VariationQuestionModel(
            order=3,
            questionId="q3",
            type="open",
            points=3.0,
            stemText="Demonstre o teorema de Pitágoras com $\\sqrt{a^2 + b^2} = c$.",
            discursiveLines=3,
            drawingBoxLines=4,
        ),
    ]


def _make_request(preset: str, duplex: bool = False, paper: str = "a4", variations_count: int = 1) -> ExamCompileRequest:
    margins_map = {
        "standard_2col": MarginsCm(top=1.5, right=1.5, bottom=1.5, left=1.5),
        "standard_1col": MarginsCm(top=2.0, right=2.0, bottom=2.0, left=2.0),
        "economic": MarginsCm(top=1.0, right=1.0, bottom=1.0, left=1.0),
        "ultra_compact": MarginsCm(top=0.5, right=0.5, bottom=0.5, left=0.5),
        "accessibility": MarginsCm(top=1.5, right=1.5, bottom=1.5, left=1.5),
    }
    cols = 1 if preset in ("standard_1col", "accessibility") else 2
    size = 14.0 if preset == "accessibility" else (8.5 if preset == "ultra_compact" else 10.0)
    layout = LayoutConfig(
        preset=preset,
        columns=cols,
        marginsCm=margins_map[preset],
        fontSizePt=size,
        paperSize=paper,
        duplex=duplex,
        compactHeader=preset in ("economic", "ultra_compact"),
    )
    variations = [
        VariationInputModel(
            variationIndex=i,
            variationCode=f"2026001.{i}",
            qrText=f"MPMV1:test.{i}",
            student=StudentInfoModel(id=f"s{i}", code=f"2026{i:03d}", name=f"Aluno Teste {i + 1}") if i == 0 else None,
            questions=_sample_questions(),
        )
        for i in range(variations_count)
    ]
    return ExamCompileRequest(
        examTitle="Avaliação de Matemática — Teste",
        totalScore=10.0,
        header=HeaderConfig(
            institution="CETEP",
            discipline="Matemática",
            professor="Thauan Silva",
            instructions="Resolva com atenção.",
        ),
        layout=layout,
        variations=variations,
    )


def test_compile_all_five_presets_including_ultra_compact_05cm():
    for preset in ("standard_2col", "standard_1col", "economic", "ultra_compact", "accessibility"):
        req = _make_request(preset=preset, duplex=False, paper="a4", variations_count=1)
        pdf_bytes, pages = compile_exam_pdf(req)
        assert pdf_bytes[:4] == b"%PDF"
        assert pages >= 1


def test_ultra_compact_paper_sizes_and_duplex_even_pages():
    # Duas variacoes de 1 pagina com duplex=True devem gerar exatamente 4 paginas (2 por aluno)
    req_duplex = _make_request(preset="ultra_compact", duplex=True, paper="a4", variations_count=2)
    pdf_bytes, pages = compile_exam_pdf(req_duplex)
    reader = PdfReader(io.BytesIO(pdf_bytes))
    assert pages == 4
    assert len(reader.pages) == 4

    # Dimensoes A4 (~595 x 842 pt) e Letter (~612 x 792 pt)
    box_a4 = reader.pages[0].mediabox
    assert abs(float(box_a4.width) - 595.28) < 2.0

    for paper_id, expected_w in (("letter", 612.0), ("legal", 612.0), ("a5", 419.53)):
        req_p = _make_request(preset="ultra_compact", duplex=False, paper=paper_id, variations_count=1)
        p_bytes, _ = compile_exam_pdf(req_p)
        r_p = PdfReader(io.BytesIO(p_bytes))
        assert abs(float(r_p.pages[0].mediabox.width) - expected_w) < 2.5


def test_api_preview_png_and_answer_sheets_only():
    client = TestClient(app)

    # Preview PNG
    req = _make_request("ultra_compact", duplex=True, variations_count=2)
    resp = client.post("/v1/pdf/preview?output=png", json=req.model_dump())
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/png"
    assert resp.content[:8] == b"\x89PNG\r\n\x1a\n"

    # Modo So Gabarito (4 por folha A4)
    as_req = AnswerSheetOnlyRequest(
        examTitle="Simulado Bimestral",
        layout=LayoutConfig(preset="economic", marginsCm=MarginsCm(top=1.0, right=1.0, bottom=1.0, left=1.0), answerSheetsPerPage=4),
        questionsSpec=[
            AnswerSheetQuestionSpec(order=1, type="mc", points=2.5, nItems=5),
            AnswerSheetQuestionSpec(order=2, type="tf", points=2.5, nItems=3),
        ],
        variations=[
            VariationInputModel(variationIndex=i, variationCode=f"2026999.{i}", qrText=f"MPMV1:as.{i}")
            for i in range(4)
        ],
    )
    resp_as = client.post("/v1/pdf/answer-sheets", json=as_req.model_dump())
    assert resp_as.status_code == 200
    assert resp_as.headers["content-type"] == "application/pdf"
    assert int(resp_as.headers["x-page-count"]) == 1


def test_matrix_latex_and_answer_sheets_ultra_compact_with_custom_header():
    from app.pdf.richtext_to_typst import latex_to_typst_math
    from app.pdf.typst_builder import compile_answer_sheets_only_pdf

    typst_mat = latex_to_typst_math(r"\begin{pmatrix} a & b \\ c & d \end{pmatrix}")
    assert 'mat(delim: "("' in typst_mat

    # PNG 1x1 minimo em base64 para validar customHeaderBase64 no So Gabarito
    tiny_png_b64 = (
        "data:image/png;base64,"
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    )
    as_req = AnswerSheetOnlyRequest(
        examTitle="Só Gabarito Ultra-Compacto",
        header=HeaderConfig(customHeaderBase64=tiny_png_b64),
        layout=LayoutConfig(
            preset="ultra_compact",
            marginsCm=MarginsCm(top=0.5, right=0.5, bottom=0.5, left=0.5),
            answerSheetsPerPage=4,
        ),
        questionsSpec=[
            AnswerSheetQuestionSpec(order=1, type="mc", points=2.0, nItems=5),
            AnswerSheetQuestionSpec(order=2, type="tf", points=2.0, nItems=3),
        ],
        variations=[
            VariationInputModel(variationIndex=i, variationCode=f"SGUC.{i}", qrText=f"MPMV1:sg.{i}")
            for i in range(4)
        ],
    )
    pdf_bytes, pages = compile_answer_sheets_only_pdf(as_req)
    assert pages == 1
    assert pdf_bytes[:4] == b"%PDF"


def test_per_variation_page_numbering_watermark_and_multipage_preview():
    req = _make_request(preset="standard_1col", duplex=True, variations_count=2)
    req_wm = req.model_copy(
        update={
            "pageNumberingPerVariation": True,
            "watermarkMode": "hourly_educational",
            "watermarkLabel": "USO EDUCACIONAL GRATUITO - 2026-12-03 04h",
        }
    )
    pdf_bytes, pages = compile_exam_pdf(req_wm)
    reader = PdfReader(io.BytesIO(pdf_bytes))
    assert pages == len(reader.pages)
    assert pages >= 2
    # Cada variacao reinicia contagem em "Página 1 de ..."
    first_page_txt = reader.pages[0].extract_text() or ""
    assert "Página 1 de" in first_page_txt

    client = TestClient(app)
    resp = client.post("/v1/pdf/preview?output=json&maxPages=6", json=req_wm.model_dump())
    assert resp.status_code == 200
    body = resp.json()
    assert body["pageCount"] >= 1
    assert body["renderedPages"] == len(body["pages"])
    assert body["pages"][0].startswith("data:image/png;base64,")


def test_pdf_header_formatting_student_name_enrollment_and_items():
    """Valida visualizacao, formatacao do cabecalho nominal (Aluno/Matricula), itens e verso em branco."""
    req = _make_request(preset="standard_2col", duplex=True, variations_count=1)
    req.variations[0].student = StudentInfoModel(
        id="st-nominal",
        code="202630860139",
        name="ANDRESSA CARDOSO SERRA",
    )
    pdf_bytes, pages = compile_exam_pdf(req)
    reader = PdfReader(io.BytesIO(pdf_bytes))
    assert pages == len(reader.pages)
    assert pages % 2 == 0  # duplex gera numero par de paginas

    p1_text = reader.pages[0].extract_text() or ""
    assert "Aluno(a): ANDRESSA CARDOSO SERRA" in p1_text
    assert "Matrícula: 202630860139" in p1_text
    assert "Aluno(a): 202630860139" not in p1_text
    assert "Q.1" in p1_text
    assert "Q.2" in p1_text
    assert "Q.3" in p1_text

    # Verso em branco nao deve conter nenhum texto impresso
    if pages >= 2:
        verso_text = (reader.pages[-1].extract_text() or "").strip()
        assert verso_text == ""

    # Verifica renderizacao visual PNG da pagina 1 via endpoint de preview
    client = TestClient(app)
    resp = client.post("/v1/pdf/preview?output=png", json=req.model_dump())
    assert resp.status_code == 200
    assert resp.content[:4] == b"\x89PNG"
    assert len(resp.content) > 5000
