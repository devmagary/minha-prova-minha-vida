from __future__ import annotations

import io
import os
import time
from typing import Annotated

import pypdfium2 as pdfium
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response

from app.models import AnswerSheetOnlyRequest, ExamCompileRequest
from app.pdf.typst_builder import compile_answer_sheets_only_pdf, compile_exam_pdf


app = FastAPI(
    title="Minha Prova Minha Vida — Exam Engine",
    version="0.1.0",
    description="Motor de compilacao Typst (PDF) e leitura optica OMR (OpenCV + ZXing).",
)


def verify_engine_secret(
    x_engine_secret: Annotated[str | None, Header()] = None,
) -> None:
    expected = os.getenv("EXAM_ENGINE_SECRET", "").strip()
    if expected and x_engine_secret != expected:
        raise HTTPException(status_code=401, detail="Invalid X-Engine-Secret")


EngineAuthDep = Annotated[None, Depends(verify_engine_secret)]


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "exam-engine"}


@app.post("/v1/pdf/compile")
async def compile_pdf(req: ExamCompileRequest, _: EngineAuthDep) -> Response:
    t0 = time.perf_counter()
    pdf_bytes, page_count = compile_exam_pdf(req)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "X-Page-Count": str(page_count),
            "X-Compile-Ms": str(elapsed_ms),
            "Content-Disposition": 'inline; filename="prova.pdf"',
        },
    )


@app.post("/v1/pdf/preview")
async def preview_pdf(
    req: ExamCompileRequest,
    _: EngineAuthDep,
    output: Annotated[str, Query()] = "png",
) -> Response:
    preview_req = req.model_copy(
        update={
            "variations": req.variations[:1],
            "layout": req.layout.model_copy(update={"duplex": False}),
        }
    )
    t0 = time.perf_counter()
    pdf_bytes, page_count = compile_exam_pdf(preview_req)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    if output == "pdf":
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"X-Page-Count": str(page_count), "X-Compile-Ms": str(elapsed_ms)},
        )

    pdf_doc = pdfium.PdfDocument(pdf_bytes)
    try:
        page = pdf_doc[0]
        bitmap = page.render(scale=150 / 72)
        pil_img = bitmap.to_pil()
        buf = io.BytesIO()
        pil_img.save(buf, format="PNG")
    finally:
        pdf_doc.close()

    return Response(
        content=buf.getvalue(),
        media_type="image/png",
        headers={"X-Page-Count": str(page_count), "X-Compile-Ms": str(elapsed_ms)},
    )


@app.post("/v1/pdf/answer-sheets")
async def compile_answer_sheets(req: AnswerSheetOnlyRequest, _: EngineAuthDep) -> Response:
    t0 = time.perf_counter()
    pdf_bytes, page_count = compile_answer_sheets_only_pdf(req)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "X-Page-Count": str(page_count),
            "X-Compile-Ms": str(elapsed_ms),
            "Content-Disposition": 'inline; filename="gabaritos.pdf"',
        },
    )
