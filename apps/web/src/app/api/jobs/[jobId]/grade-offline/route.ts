import { NextResponse, type NextRequest } from "next/server";
import { decodeAndVerifyQrPayload, recomputeSubmissionFromAnswerKey } from "@mpmv/core";
import { getAuthenticatedTeacher, getQrHmacSecret } from "@/lib/auth";
import { enforceFreeTierQuota } from "@/lib/quotas";
import { getPrintJobDetails, upsertGradingSubmission } from "@/lib/store";

export const dynamic = "force-dynamic";

const MAX_AUDIT_IMAGE_BYTES = 360 * 1024;

interface OfflineGradeBody {
  clientSubmissionId?: string;
  variationCode?: string;
  qrRaw?: string | null;
  studentId?: string | null;
  studentName?: string | null;
  enrollmentCode?: string | null;
  objectiveScore?: number | string;
  discursiveScore?: number | string;
  needsReview?: boolean;
  questions?: unknown[];
  detectedAnswers?: unknown[];
  annotatedImageBase64?: string | null;
}

export async function POST(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as OfflineGradeBody;
    const clientSubmissionId = (body.clientSubmissionId || "").trim() || null;

    const details = await getPrintJobDetails(params.jobId, user.email);
    if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

    // Idempotencia para reenvios da fila offline IndexedDB
    if (clientSubmissionId) {
      const existing = details.submissions.find(
        (s) =>
          s.manualOverrides &&
          typeof s.manualOverrides === "object" &&
          (s.manualOverrides as Record<string, unknown>).clientSubmissionId === clientSubmissionId,
      );
      if (existing) {
        return NextResponse.json({ submission: existing, idempotent: true });
      }
    }

    const quota = await enforceFreeTierQuota(user.email, "omr");
    if (!quota.allowed) {
      return NextResponse.json(
        { error: quota.message },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds) } },
      );
    }

    const rawQr = (body.qrRaw || "").trim();
    let qrVariationCode: string | null = null;
    let qrStudent: { id?: string; code?: string; name?: string } | null = null;

    if (rawQr) {
      const secret = getQrHmacSecret();
      const verified = decodeAndVerifyQrPayload(rawQr, secret);
      if (!verified.valid) {
        return NextResponse.json(
          { error: `Assinatura do QR Code inválida (${verified.reason}).` },
          { status: 422 },
        );
      }
      qrVariationCode = verified.payload.vc;
      qrStudent = verified.payload.st ?? null;
    }

    const variationCodeInput = (body.variationCode || qrVariationCode || "").trim();
    if (!variationCodeInput) {
      return NextResponse.json({ error: "Código da folha (variationCode) obrigatório." }, { status: 400 });
    }

    if (qrVariationCode && qrVariationCode.toLowerCase() !== variationCodeInput.toLowerCase()) {
      return NextResponse.json({ error: "variationCode divergente do QR Code assinado." }, { status: 422 });
    }

    const variation = details.variations.find(
      (v) => v.variationCode.toLowerCase() === variationCodeInput.toLowerCase(),
    );
    if (!variation) {
      return NextResponse.json(
        { error: `Variação '${variationCodeInput}' não pertence ao lote ${details.job.publicJobCode}.` },
        { status: 404 },
      );
    }

    let scanImageDataUri: string | null = null;
    const rawImage = (body.annotatedImageBase64 || "").trim();
    if (rawImage) {
      const cleanB64 = rawImage.includes(",") ? rawImage.split(",").pop() || "" : rawImage;
      const buf = Buffer.from(cleanB64, "base64");
      if (buf.length > MAX_AUDIT_IMAGE_BYTES) {
        return NextResponse.json(
          { error: "Recorte auditável excede o limite de 360 KB." },
          { status: 413 },
        );
      }
      if (buf.length > 0) {
        scanImageDataUri = `data:image/jpeg;base64,${cleanB64}`;
      }
    }

    const rawDiscursive = Number(body.discursiveScore) || 0;
    const studentIdInput = (body.studentId || "").trim() || null;
    const resolvedStudentId = studentIdInput ?? variation.studentId ?? qrStudent?.id ?? null;
    const rawDetectedAnswers = Array.isArray(body.detectedAnswers)
      ? body.detectedAnswers
      : Array.isArray(body.questions)
        ? body.questions
        : [];

    let detectedAnswers: unknown[] = rawDetectedAnswers;
    let objectiveScore: number;
    let discursiveScore: number;
    let finalScore: number;
    let resolvedMaxScore: number;
    let status: "pending_review" | "confirmed";

    if (rawDetectedAnswers.length > 0 && variation.answerKey.length > 0) {
      const recomputed = recomputeSubmissionFromAnswerKey({
        answerKey: variation.answerKey,
        tfScoringMode: details.job.tfScoringMode,
        detectedAnswers: rawDetectedAnswers,
        discursiveScore: rawDiscursive,
      });
      detectedAnswers = recomputed.detectedAnswers;
      objectiveScore = recomputed.objectiveScore;
      discursiveScore = recomputed.discursiveScore;
      finalScore = recomputed.finalScore;
      resolvedMaxScore = recomputed.maxScore;
      status = recomputed.needsReview ? "pending_review" : "confirmed";
    } else {
      const totalMax = Number(
        variation.answerKey.reduce((acc, q) => acc + Number(q.points), 0).toFixed(2),
      );
      const maxObjectiveFromKey = Number(
        variation.answerKey
          .filter((q) => q.type !== "open")
          .reduce((acc, q) => acc + Number(q.points), 0)
          .toFixed(2),
      );
      resolvedMaxScore = totalMax > 0 ? totalMax : maxObjectiveFromKey || 10;
      const maxObjAllowed = maxObjectiveFromKey > 0 ? maxObjectiveFromKey : resolvedMaxScore;

      const rawObjective = Number(body.objectiveScore) || 0;
      objectiveScore = Number(Math.max(0, Math.min(rawObjective, maxObjAllowed)).toFixed(2));
      const maxDiscursive = Math.max(0, Number((resolvedMaxScore - objectiveScore).toFixed(2)));
      discursiveScore = Number(Math.max(0, Math.min(rawDiscursive, maxDiscursive)).toFixed(2));
      finalScore = Number((objectiveScore + discursiveScore).toFixed(2));
      status = body.needsReview ? "pending_review" : "confirmed";
    }

    const submission = await upsertGradingSubmission({
      ownerEmail: user.email,
      printJobId: details.job.id,
      variationId: variation.id,
      variationCode: variation.variationCode,
      studentId: resolvedStudentId,
      studentName: body.studentName ?? qrStudent?.name ?? null,
      enrollmentCode: body.enrollmentCode ?? qrStudent?.code ?? null,
      detectedAnswers,
      manualOverrides: clientSubmissionId ? { clientSubmissionId, offlineWasm: true } : { offlineWasm: true },
      objectiveScore,
      discursiveScore,
      finalScore,
      maxScore: resolvedMaxScore,
      scanImageBase64: scanImageDataUri,
      status,
    });

    return NextResponse.json({ submission, idempotent: false });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao salvar correção offline." },
      { status: 500 },
    );
  }
}
