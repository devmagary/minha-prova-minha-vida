import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { updateSubmissionManual } from "@/lib/store";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as {
      studentId?: string | null;
      discursiveScore?: number;
      status?: "pending_review" | "confirmed";
    };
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
