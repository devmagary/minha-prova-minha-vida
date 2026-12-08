import { NextResponse, type NextRequest } from "next/server";
import { recomputeSubmissionFromAnswerKey } from "@mpmv/core";
import { getAuthenticatedTeacher, getQrHmacSecret } from "@/lib/auth";
import { callEngineOmrGrade } from "@/lib/engine";
import { enforceFreeTierQuota } from "@/lib/quotas";
import { getPrintJobDetails, upsertGradingSubmission } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const quota = await enforceFreeTierQuota(user.email, "omr");
  if (!quota.allowed) {
    return NextResponse.json(
      { error: quota.message },
      { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds) } },
    );
  }

  try {
    const details = await getPrintJobDetails(params.jobId, user.email);
    if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    let fileBlob: Blob;
    let fileName = "scan.jpg";
    let studentIdOverride: string | null = null;
    let discursiveScore = 0;

    if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        fileBase64?: string;
        fileName?: string;
        studentId?: string | null;
        discursiveScore?: number | string;
      };
      const rawB64 = (body.fileBase64 || "").trim();
      if (!rawB64) {
        return NextResponse.json({ error: "Envie a imagem do cartão-resposta." }, { status: 400 });
      }
      const cleanB64 = rawB64.includes(",") ? rawB64.split(",").pop() || "" : rawB64;
      const buf = Buffer.from(cleanB64, "base64");
      if (buf.length === 0) {
        return NextResponse.json({ error: "Imagem inválida ou vazia." }, { status: 400 });
      }
      fileBlob = new Blob([buf], { type: "image/jpeg" });
      fileName = body.fileName || "cartao-resposta.jpg";
      studentIdOverride = (body.studentId || "").trim() || null;
      discursiveScore = Number(body.discursiveScore) || 0;
    } else {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Envie a imagem do cartão-resposta." }, { status: 400 });
      }
      fileBlob = file;
      fileName = file.name || "scan.jpg";
      studentIdOverride = (form.get("studentId")?.toString() || "").trim() || null;
      const discursiveRaw = form.get("discursiveScore")?.toString();
      discursiveScore = discursiveRaw ? Number(discursiveRaw) || 0 : 0;
    }

    const omr = await callEngineOmrGrade({
      fileBlob,
      fileName,
      qrHmacSecret: getQrHmacSecret(),
      tfScoringMode: details.job.tfScoringMode,
    });

    if (!omr.success || !omr.variationCode) {
      return NextResponse.json(
        {
          error: omr.warnings[0] || "Não foi possível ler o QR/gabarito desta foto.",
          omr,
        },
        { status: 422 },
      );
    }

    const variation = details.variations.find(
      (v) => v.variationCode.toLowerCase() === omr.variationCode!.toLowerCase(),
    );
    if (!variation) {
      return NextResponse.json(
        { error: `Variação '${omr.variationCode}' não pertence ao lote ${details.job.publicJobCode}.`, omr },
        { status: 404 },
      );
    }

    let detectedAnswers: unknown[] = omr.questions;
    let objectiveScore: number;
    let clampedDiscursive: number;
    let finalScore: number;
    let resolvedMaxScore: number;
    let status: "pending_review" | "confirmed";

    if (omr.questions.length > 0 && variation.answerKey.length > 0) {
      const recomputed = recomputeSubmissionFromAnswerKey({
        answerKey: variation.answerKey,
        tfScoringMode: details.job.tfScoringMode,
        detectedAnswers: omr.questions,
        discursiveScore,
      });
      detectedAnswers = recomputed.detectedAnswers;
      objectiveScore = recomputed.objectiveScore;
      clampedDiscursive = recomputed.discursiveScore;
      finalScore = recomputed.finalScore;
      resolvedMaxScore = recomputed.maxScore;
      status = recomputed.needsReview ? "pending_review" : "confirmed";
    } else {
      const totalMax = Number(
        variation.answerKey.reduce((acc, q) => acc + Number(q.points), 0).toFixed(2),
      );
      resolvedMaxScore = totalMax > 0 ? totalMax : omr.maxObjectiveScore;
      objectiveScore = Number(omr.objectiveScore.toFixed(2));
      const maxDiscursive = Math.max(0, Number((resolvedMaxScore - objectiveScore).toFixed(2)));
      clampedDiscursive = Math.max(0, Math.min(discursiveScore, maxDiscursive));
      finalScore = Number((objectiveScore + clampedDiscursive).toFixed(2));
      status = omr.needsReview ? "pending_review" : "confirmed";
    }

    const resolvedStudentId = studentIdOverride ?? variation.studentId ?? omr.student?.id ?? null;

    const submission = await upsertGradingSubmission({
      ownerEmail: user.email,
      printJobId: details.job.id,
      variationId: variation.id,
      variationCode: variation.variationCode,
      studentId: resolvedStudentId,
      studentName: omr.student?.name ?? null,
      enrollmentCode: omr.student?.code ?? null,
      detectedAnswers,
      manualOverrides: {},
      objectiveScore,
      discursiveScore: clampedDiscursive,
      finalScore,
      maxScore: resolvedMaxScore,
      scanImageBase64: omr.annotatedImageBase64
        ? `data:image/jpeg;base64,${omr.annotatedImageBase64}`
        : null,
      status,
    });

    return NextResponse.json({ submission, omr });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha na correção OMR." },
      { status: 500 },
    );
  }
}
