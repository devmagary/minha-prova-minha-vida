from __future__ import annotations

import base64
import io
import json
import os
import time
from typing import Annotated

import pypdfium2 as pdfium
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Response, UploadFile

from app.models import AnswerSheetOnlyRequest, ExamCompileRequest, OMRGradeResponse
from app.omr import grade_omr_image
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
    maxPages: Annotated[int, Query(ge=1, le=12)] = 6,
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
        if output == "json":
            pages_b64: list[str] = []
            limit = min(len(pdf_doc), maxPages)
            for idx in range(limit):
                bitmap = pdf_doc[idx].render(scale=140 / 72)
                pil_img = bitmap.to_pil()
                buf = io.BytesIO()
                pil_img.save(buf, format="PNG")
                pages_b64.append(f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}")
            return Response(
                content=json.dumps(
                    {
                        "pageCount": page_count,
                        "renderedPages": limit,
                        "compileMs": elapsed_ms,
                        "pages": pages_b64,
                    }
                ),
                media_type="application/json",
                headers={"X-Page-Count": str(page_count), "X-Compile-Ms": str(elapsed_ms)},
            )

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


@app.post("/v1/omr/grade", response_model=OMRGradeResponse)
async def grade_omr_endpoint(
    _: EngineAuthDep,
    file: Annotated[UploadFile, File()],
    qrHmacSecret: Annotated[str | None, Form()] = None,
    tfScoringMode: Annotated[str | None, Form()] = None,
    questionsSpecJson: Annotated[str | None, Form()] = None,
    answerKeyJson: Annotated[str | None, Form()] = None,
) -> OMRGradeResponse:
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Arquivo de imagem vazio.")

    secret = (qr_secret_env := os.getenv("QR_HMAC_SECRET", "").strip()) if qrHmacSecret is None else qrHmacSecret
    if qrHmacSecret is not None and qrHmacSecret == "":
        secret = qr_secret_env

    questions_spec = None
    if questionsSpecJson:
        try:
            questions_spec = json.loads(questionsSpecJson)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="questionsSpecJson invalido.") from exc

    answer_key = None
    if answerKeyJson:
        try:
            answer_key = json.loads(answerKeyJson)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="answerKeyJson invalido.") from exc

    try:
        return grade_omr_image(
            image_bytes=image_bytes,
            qr_hmac_secret=secret or None,
            tf_scoring_mode_override=tfScoringMode,
            questions_spec_override=questions_spec,
            answer_key_override=answer_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
