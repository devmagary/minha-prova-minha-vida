import { NextResponse, type NextRequest } from "next/server";
import { distributeExamScores, ExamLayoutConfigSchema } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { deleteExam, getExamById, updateExam } from "@/lib/store";
import type { ExamDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const exam = await getExamById(params.id, user.email);
  if (!exam) return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });
  return NextResponse.json({ exam });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const existing = await getExamById(params.id, user.email);
    if (!existing) return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });

    const body = (await req.json()) as Partial<ExamDTO> & { redistributeScores?: boolean };
    const patch: Partial<ExamDTO> = {};

    if (typeof body.title === "string") patch.title = body.title.trim() || existing.title;
    if (body.gradingMode === "target_auto" || body.gradingMode === "free_sum") {
      patch.gradingMode = body.gradingMode;
    }
    if (typeof body.targetTotalScore === "number") {
      patch.targetTotalScore = Math.max(0, body.targetTotalScore);
    }
    if (body.tfScoringMode === "proportional" || body.tfScoringMode === "all_or_nothing") {
      patch.tfScoringMode = body.tfScoringMode;
    }
    if (body.headerConfig) patch.headerConfig = body.headerConfig;
    if (body.layoutConfig) {
      const parsedLayout = ExamLayoutConfigSchema.safeParse(body.layoutConfig);
      if (!parsedLayout.success) {
        return NextResponse.json({ error: "Configuração de layout inválida." }, { status: 400 });
      }
      patch.layoutConfig = parsedLayout.data;
    }
    if (body.releaseLevel) patch.releaseLevel = body.releaseLevel;
    if (body.releaseAt !== undefined) patch.releaseAt = body.releaseAt;

    let items = body.items ?? existing.items;
    const gradingMode = patch.gradingMode ?? existing.gradingMode;
    const targetTotal = patch.targetTotalScore ?? existing.targetTotalScore;

    if (body.redistributeScores || (body.items && gradingMode === "target_auto")) {
      const dist = distributeExamScores({
        targetTotal,
        mode: gradingMode,
        items: items.map((it) => ({
          id: it.questionId,
          points: Number(it.points),
          locked: Boolean(it.pointsLocked),
        })),
      });
      const ptsByQ = new Map(dist.items.map((d) => [d.id, d.points]));
      items = items.map((it) => ({
        ...it,
        points: ptsByQ.get(it.questionId) ?? it.points,
      }));
    }

    patch.items = items;
    const updated = await updateExam(params.id, user.email, patch);
    return NextResponse.json({ exam: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar avaliação." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const deleteJobs = req.nextUrl.searchParams.get("deleteJobs") === "true";
  const result = await deleteExam(params.id, user.email, { deleteJobs });
  if (!result.deleted) return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });
  return NextResponse.json({ ok: true, deletedJobIds: result.deletedJobIds });
}
