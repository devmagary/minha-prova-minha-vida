import { NextResponse, type NextRequest } from "next/server";
import { QuestionSchema } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { deleteQuestion, updateQuestion } from "@/lib/store";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = QuestionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos." },
        { status: 400 },
      );
    }
    const updated = await updateQuestion(params.id, user.email, {
      ...parsed.data,
      stemDoc: parsed.data.stemDoc ?? {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: parsed.data.stemText }] }],
      },
    });
    if (!updated) return NextResponse.json({ error: "Questão não encontrada." }, { status: 404 });
    return NextResponse.json({ question: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar questão." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const ok = await deleteQuestion(params.id, user.email);
  if (!ok) return NextResponse.json({ error: "Questão não encontrada." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
