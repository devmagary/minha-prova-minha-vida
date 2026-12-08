import { NextResponse, type NextRequest } from "next/server";
import { applyRegradeToVariationKey, recomputeSubmissionFromAnswerKey } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { getPrintJobDetails, persistJobRegrade } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const details = await getPrintJobDetails(params.jobId, user.email);
    if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

    const body = (await req.json()) as {
      questionOrder?: number;
      action?: "annul" | "change_key";
      newCorrectIndex?: number;
      newTfKey?: boolean[];
    };

    if (
      typeof body.questionOrder !== "number" ||
      (body.action !== "annul" && body.action !== "change_key")
    ) {
      return NextResponse.json({ error: "Dados de recálculo inválidos." }, { status: 400 });
    }

    const baseVariation =
      details.variations.find((v) => v.variationIndex === 0) ?? details.variations[0];
    if (!baseVariation) {
      return NextResponse.json({ error: "Nenhuma variação encontrada no lote." }, { status: 400 });
    }

    const baseKeyItem = baseVariation.answerKey.find((ak) => ak.order === body.questionOrder);
    if (!baseKeyItem) {
      return NextResponse.json(
        { error: `Questão Q.${body.questionOrder} não encontrada neste lote.` },
        { status: 400 },
      );
    }

    if (body.action === "change_key" && baseKeyItem.type === "open") {
      return NextResponse.json(
        { error: "Questões discursivas só podem ser anuladas nesta ferramenta." },
        { status: 400 },
      );
    }

    const baseQOrder = (
      baseVariation.questionOrder as Array<{
        order?: number;
        questionId?: string;
        optionOrder?: number[];
      }>
    ).find((q) => q.questionId === baseKeyItem.questionId || q.order === baseKeyItem.order);

    let canonicalCorrectIndex: number | undefined;
    let canonicalTfKey: boolean[] | undefined;

    if (body.action === "change_key" && baseKeyItem.type === "mc") {
      if (
        typeof body.newCorrectIndex !== "number" ||
        body.newCorrectIndex < 0 ||
        body.newCorrectIndex >= 8
      ) {
        return NextResponse.json({ error: "Alternativa oficial inválida." }, { status: 400 });
      }
      canonicalCorrectIndex =
        Array.isArray(baseQOrder?.optionOrder) && baseQOrder.optionOrder.length > body.newCorrectIndex
          ? baseQOrder.optionOrder[body.newCorrectIndex]!
          : body.newCorrectIndex;
    }

    if (body.action === "change_key" && baseKeyItem.type === "tf") {
      const expectedLen = baseKeyItem.tfKey?.length ?? 0;
      if (!Array.isArray(body.newTfKey) || body.newTfKey.length !== expectedLen) {
        return NextResponse.json({ error: "Gabarito V/F oficial inválido." }, { status: 400 });
      }
      if (Array.isArray(baseQOrder?.optionOrder) && baseQOrder.optionOrder.length === expectedLen) {
        const inverted = Array.from({ length: expectedLen }, () => false);
        baseQOrder.optionOrder.forEach((origIdx, shuffledPos) => {
          inverted[origIdx] = Boolean(body.newTfKey![shuffledPos]);
        });
        canonicalTfKey = inverted;
      } else {
        canonicalTfKey = body.newTfKey.map(Boolean);
      }
    }

    const updatedVariations = details.variations.map((v) => {
      const qOrder = (
        v.questionOrder as Array<{ order: number; questionId: string; optionOrder?: number[] }>
      ).map((q) => ({
        order: q.order,
        questionId: q.questionId,
        optionOrder: q.optionOrder,
      }));
      const nextAnswerKey = applyRegradeToVariationKey({
        answerKey: v.answerKey,
        questionOrder: qOrder,
        targetQuestionId: baseKeyItem.questionId,
        action: body.action!,
        canonicalCorrectIndex,
        canonicalTfKey,
      });
      return { id: v.id, answerKey: nextAnswerKey };
    });

    const keyByVarId = new Map(updatedVariations.map((v) => [v.id, v.answerKey]));
    const now = new Date().toISOString();

    const updatedSubmissions = details.submissions.map((sub) => {
      const varKey = keyByVarId.get(sub.variationId) ?? [];
      const recomputed = recomputeSubmissionFromAnswerKey({
        answerKey: varKey,
        tfScoringMode: details.job.tfScoringMode,
        detectedAnswers: sub.detectedAnswers,
        discursiveScore: sub.discursiveScore,
      });

      const prevOverrides =
        sub.manualOverrides && typeof sub.manualOverrides === "object" ? sub.manualOverrides : {};
      const prevHistory = Array.isArray(prevOverrides.regradeHistory)
        ? (prevOverrides.regradeHistory as unknown[])
        : [];
      const nextOverrides: Record<string, unknown> = {
        ...prevOverrides,
        regradeHistory: [
          ...prevHistory,
          {
            action: body.action,
            questionOrder: body.questionOrder,
            targetQuestionId: baseKeyItem.questionId,
            at: now,
            by: user.email,
          },
        ],
      };

      return {
        id: sub.id,
        detectedAnswers: recomputed.detectedAnswers,
        objectiveScore: recomputed.objectiveScore,
        discursiveScore: recomputed.discursiveScore,
        finalScore: recomputed.finalScore,
        maxScore: recomputed.maxScore,
        manualOverrides: nextOverrides,
      };
    });

    await persistJobRegrade({
      jobId: details.job.id,
      ownerEmail: user.email,
      updatedVariations,
      updatedSubmissions,
    });

    return NextResponse.json({
      updatedVariationsCount: updatedVariations.length,
      updatedSubmissionsCount: updatedSubmissions.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao recalcular notas do lote." },
      { status: 500 },
    );
  }
}
