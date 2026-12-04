import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  buildQrPayloadFromKey,
  createLayoutFromPreset,
  encodeSignedQrPayload,
  type AnswerKeyQuestion,
  type LayoutPresetId,
  type TFScoringMode,
} from "@mpmv/core";
import { generateVariationPin, getAuthenticatedTeacher, getQrHmacSecret } from "@/lib/auth";
import { callEngineAnswerSheetsPdf } from "@/lib/engine";
import { enforceFreeTierQuota, resolveWatermarkForTeacher } from "@/lib/quotas";
import { listStudentsByClass, savePrintJobWithVariations } from "@/lib/store";
import type { HeaderConfig, PrintJobDTO, PrintVariationDTO } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface StandaloneQuestionSpec {
  order: number;
  type: "mc" | "tf";
  points: number;
  nItems: number;
  correctIndex?: number;
  tfKey?: boolean[];
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as {
      title: string;
      instructions?: string;
      preset?: LayoutPresetId;
      cardsPerPage?: 1 | 2 | 4;
      paperSize?: "a4" | "letter" | "legal" | "a5";
      tfScoringMode?: TFScoringMode;
      classId?: string | null;
      copiesCount?: number;
      header?: Partial<HeaderConfig>;
      questions: StandaloneQuestionSpec[];
    };

    if (!body.questions || body.questions.length === 0) {
      return NextResponse.json({ error: "Defina pelo menos 1 questão no cartão-resposta." }, { status: 400 });
    }

    const quota = await enforceFreeTierQuota(user.email, "pdf");
    if (!quota.allowed) {
      return NextResponse.json(
        { error: quota.message },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds) } },
      );
    }
    const watermark = resolveWatermarkForTeacher(user.email);

    const jobId = crypto.randomUUID();
    const jobCode = `SG-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const secret = getQrHmacSecret();
    const tfScoringMode: TFScoringMode = body.tfScoringMode ?? "proportional";
    const cardsPerPage = body.cardsPerPage ?? 2;

    const students = body.classId ? await listStudentsByClass(body.classId, user.email) : [];
    const totalVariations =
      students.length > 0 ? students.length : Math.max(1, Math.min(200, Number(body.copiesCount || 2)));

    const optionCountsByOrder: Record<number, number> = {};
    const answerKey: AnswerKeyQuestion[] = body.questions.map((q, idx) => {
      const order = idx + 1;
      optionCountsByOrder[order] = q.nItems;
      return {
        order,
        questionId: `sg-${order}`,
        type: q.type,
        points: Number(q.points),
        correctIndex: q.type === "mc" ? (q.correctIndex ?? 0) : undefined,
        tfKey: q.type === "tf" ? (q.tfKey ?? Array.from({ length: q.nItems }, () => true)) : undefined,
      };
    });

    const totalScore = Number(answerKey.reduce((acc, q) => acc + q.points, 0).toFixed(2));
    const dbVariations: PrintVariationDTO[] = [];
    const engineVariations = [];

    for (let idx = 0; idx < totalVariations; idx++) {
      const student = students[idx] ?? null;
      const variationCode = `${jobCode}.${idx}`;
      const qrObj = buildQrPayloadFromKey({
        jobCode,
        variationIndex: idx,
        tfScoringMode,
        answerKey,
        optionCountsByOrder,
        student: student ? { id: student.id, code: student.enrollmentCode, name: student.fullName } : undefined,
      });
      const qrText = encodeSignedQrPayload(qrObj, secret);

      engineVariations.push({
        variationIndex: idx,
        variationCode,
        qrText,
        student: student ? { id: student.id, code: student.enrollmentCode, name: student.fullName } : null,
        questions: [] as [],
      });

      dbVariations.push({
        id: crypto.randomUUID(),
        printJobId: jobId,
        variationIndex: idx,
        variationCode,
        variationPin: generateVariationPin(),
        studentId: student?.id ?? null,
        questionOrder: answerKey.map((a) => ({ order: a.order, questionId: a.questionId })),
        answerKey,
        qrPayload: qrText,
      });
    }

    const layout = createLayoutFromPreset(body.preset ?? "economic", {
      paperSize: body.paperSize ?? "a4",
      answerSheetsPerPage: cardsPerPage,
      duplex: false,
    });

    const compiled = await callEngineAnswerSheetsPdf({
      examTitle: body.title || "Cartão-Resposta Avulso",
      instructions: body.instructions,
      totalScore,
      header: {
        institution: body.header?.institution || "",
        department: body.header?.department || "",
        course: body.header?.course || "",
        discipline: body.header?.discipline || "",
        professor: body.header?.professor || "",
        className: body.header?.className || "",
        dateLabel: body.header?.dateLabel || "",
        instructions: body.instructions || "",
        customHeaderBase64: body.header?.customHeaderBase64 || null,
      },
      layout,
      questionsSpec: body.questions.map((q, idx) => ({
        order: idx + 1,
        type: q.type,
        points: Number(q.points),
        nItems: q.nItems,
      })),
      variations: engineVariations,
      watermarkMode: watermark.watermarkMode,
      watermarkLabel: watermark.watermarkLabel,
    });

    const job: PrintJobDTO = {
      id: jobId,
      ownerEmail: user.email,
      publicJobCode: jobCode,
      examId: null,
      classId: body.classId || null,
      title: body.title || "Cartão-Resposta Avulso",
      isAnswerSheetOnly: true,
      randomizationMode: "none",
      tfScoringMode,
      totalVariations,
      frozenLayout: layout,
      frozenAnswerSheetSpec: body.questions,
      releaseLevel: "private",
      releaseAt: null,
      pdfStoragePath: null,
      createdAt: new Date().toISOString(),
    };

    await savePrintJobWithVariations(job, dbVariations);

    return NextResponse.json({
      job,
      pageCount: compiled.pageCount,
      pdfBase64: Buffer.from(compiled.buffer).toString("base64"),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao gerar Só Gabarito." },
      { status: 500 },
    );
  }
}
