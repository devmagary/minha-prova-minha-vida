import { NextResponse, type NextRequest } from "next/server";
import { applySubmissionQuestionOverrides, type QuestionOverrideInput } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { getSubmissionWithContext, updateSubmissionManual } from "@/lib/store";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as {
      studentId?: string | null;
      discursiveScore?: number;
      status?: "pending_review" | "confirmed";
      questionOverrides?: QuestionOverrideInput[];
    };

    if (Array.isArray(body.questionOverrides) && body.questionOverrides.length > 0) {
      const ctx = await getSubmissionWithContext(params.id, user.email);
      if (!ctx) return NextResponse.json({ error: "Submissão não encontrada." }, { status: 404 });

      const recomputed = applySubmissionQuestionOverrides({
        answerKey: ctx.variation.answerKey,
        tfScoringMode: ctx.job.tfScoringMode,
        existingDetectedAnswers: ctx.submission.detectedAnswers,
        overrides: body.questionOverrides,
        discursiveScore: body.discursiveScore ?? ctx.submission.discursiveScore,
      });

      const prevOverrides =
        ctx.submission.manualOverrides && typeof ctx.submission.manualOverrides === "object"
          ? ctx.submission.manualOverrides
          : {};
      const prevEdits =
        prevOverrides.manualQuestionEdits && typeof prevOverrides.manualQuestionEdits === "object"
          ? (prevOverrides.manualQuestionEdits as Record<string, unknown>)
          : {};
      const nextEdits: Record<string, unknown> = { ...prevEdits };
      const editedAt = new Date().toISOString();
      for (const ov of body.questionOverrides) {
        nextEdits[String(ov.order)] = {
          selectedIndices: ov.selectedIndices,
          tfMarks: ov.tfMarks,
          editedAt,
          editedBy: user.email,
        };
      }

      const updated = await updateSubmissionManual(params.id, user.email, {
        studentId: body.studentId,
        discursiveScore: recomputed.discursiveScore,
        objectiveScore: recomputed.objectiveScore,
        detectedAnswers: recomputed.detectedAnswers,
        manualOverrides: {
          ...prevOverrides,
          manualQuestionEdits: nextEdits,
        },
        status: body.status,
      });
      if (!updated) return NextResponse.json({ error: "Submissão não encontrada." }, { status: 404 });
      return NextResponse.json({ submission: updated });
    }

    const updated = await updateSubmissionManual(params.id, user.email, {
      studentId: body.studentId,
      discursiveScore: body.discursiveScore,
      status: body.status,
    });
    if (!updated) return NextResponse.json({ error: "Submissão não encontrada." }, { status: 404 });
    return NextResponse.json({ submission: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao atualizar correção." },
      { status: 400 },
    );
  }
}
