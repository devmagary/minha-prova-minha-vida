import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  buildQrPayloadFromKey,
  encodeSignedQrPayload,
  generateExamVariation,
  type RandomizationMode,
} from "@mpmv/core";
import { generateVariationPin, getAuthenticatedTeacher, getQrHmacSecret } from "@/lib/auth";
import { callEngineCompilePdf, callEnginePreviewPages, type EngineVariationInput } from "@/lib/engine";
import { enforceFreeTierQuota, resolveWatermarkForTeacher } from "@/lib/quotas";
import { getExamById, listStudentsByClass, savePrintJobWithVariations } from "@/lib/store";
import type { PrintJobDTO, PrintVariationDTO } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function makePublicJobCode(): string {
  return `MP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const exam = await getExamById(params.id, user.email, { internalUnmasked: true });
    if (!exam) return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });
    if (exam.items.length === 0) {
      return NextResponse.json(
        { error: "Adicione pelo menos 1 questão na avaliação antes de gerar." },
        { status: 400 },
      );
    }

    const body = (await req.json()) as {
      action?: "preview" | "compile";
      classId?: string | null;
      variationCount?: number;
      randomizationMode?: RandomizationMode;
    };

    const action = body.action === "preview" ? "preview" : "compile";
    if (action === "compile") {
      const quota = await enforceFreeTierQuota(user.email, "pdf");
      if (!quota.allowed) {
        return NextResponse.json(
          { error: quota.message },
          { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds) } },
        );
      }
    }

    const watermark = resolveWatermarkForTeacher(user.email);
    const randomizationMode: RandomizationMode = body.randomizationMode ?? "questions_and_items";
    const jobCode = action === "preview" ? "MODELO" : makePublicJobCode();
    const secret = getQrHmacSecret();

    const students = body.classId ? await listStudentsByClass(body.classId, user.email) : [];
    const totalVariations =
      action === "preview"
        ? 1
        : students.length > 0
          ? students.length
          : Math.max(1, Math.min(200, Number(body.variationCount || 1)));

    const shuffleInputs = exam.items
      .filter((it) => Boolean(it.question))
      .map((it) => ({
        questionId: it.questionId,
        type: it.question!.type,
        points: it.points,
        options: it.question!.options,
      }));

    const itemByQid = new Map(exam.items.map((it) => [it.questionId, it]));
    const engineVariations: EngineVariationInput[] = [];
    const dbVariations: PrintVariationDTO[] = [];
    const jobId = crypto.randomUUID();

    for (let idx = 0; idx < totalVariations; idx++) {
      const student = students[idx] ?? null;
      const generated = generateExamVariation({
        jobCode,
        variationIndex: idx,
        questions: shuffleInputs,
        randomizationMode,
        studentId: student?.id ?? null,
      });

      const optionCountsByOrder: Record<number, number> = {};
      const engineQuestions = generated.questions.map((gq) => {
        const meta = itemByQid.get(gq.questionId)!;
        const q = meta.question!;
        optionCountsByOrder[gq.order] = gq.shuffledOptions.length;
        return {
          order: gq.order,
          questionId: gq.questionId,
          type: q.type,
          points: gq.points,
          stemText: q.stemText,
          stemDoc: q.stemDoc,
          options: gq.shuffledOptions,
          discursiveLines: meta.discursiveLines,
          drawingBoxLines: meta.drawingBoxLines,
        };
      });

      const qrPayloadObj = buildQrPayloadFromKey({
        jobCode,
        variationIndex: idx,
        tfScoringMode: exam.tfScoringMode,
        answerKey: generated.answerKey,
        optionCountsByOrder,
        student: student
          ? { id: student.id, code: student.enrollmentCode, name: student.fullName }
          : undefined,
      });
      const qrText = encodeSignedQrPayload(qrPayloadObj, secret);

      engineVariations.push({
        variationIndex: idx,
        variationCode: generated.variationCode,
        qrText,
        student: student ? { id: student.id, code: student.enrollmentCode, name: student.fullName } : null,
        questions: engineQuestions,
      });

      dbVariations.push({
        id: crypto.randomUUID(),
        printJobId: jobId,
        variationIndex: idx,
        variationCode: generated.variationCode,
        variationPin: generateVariationPin(),
        studentId: student?.id ?? null,
        questionOrder: generated.questions.map((q) => ({
          order: q.order,
          questionId: q.questionId,
          optionOrder: q.optionOrder,
        })),
        answerKey: generated.answerKey,
        qrPayload: qrText,
      });
    }

    const totalScore = Number(
      exam.items.reduce((acc, it) => acc + Number(it.points), 0).toFixed(2),
    );
    const baseAppUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");

    const enginePayload = {
      examTitle: exam.title,
      totalScore,
      tfScoringMode: exam.tfScoringMode,
      resultPortalUrl: `${baseAppUrl}/resultado`,
      header: exam.headerConfig,
      layout: exam.layoutConfig,
      variations: engineVariations,
      pageNumberingPerVariation: true,
      watermarkMode: watermark.watermarkMode,
      watermarkLabel: watermark.watermarkLabel,
    };

    if (action === "preview") {
      const preview = await callEnginePreviewPages(enginePayload, 6);
      return NextResponse.json(preview);
    }

    const compiled = await callEngineCompilePdf(enginePayload);
    const job: PrintJobDTO = {
      id: jobId,
      ownerEmail: user.email,
      publicJobCode: jobCode,
      examId: exam.id,
      classId: body.classId || null,
      title: exam.title,
      isAnswerSheetOnly: false,
      randomizationMode,
      tfScoringMode: exam.tfScoringMode,
      totalVariations,
      frozenLayout: exam.layoutConfig,
      frozenAnswerSheetSpec: null,
      releaseLevel: exam.releaseLevel,
      releaseAt: exam.releaseAt,
      pdfStoragePath: null,
      createdAt: new Date().toISOString(),
    };

    await savePrintJobWithVariations(job, dbVariations);

    return NextResponse.json({
      job,
      pageCount: compiled.pageCount,
      compileMs: compiled.compileMs,
      pdfBase64: Buffer.from(compiled.buffer).toString("base64"),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao gerar PDF da avaliação." },
      { status: 500 },
    );
  }
}
