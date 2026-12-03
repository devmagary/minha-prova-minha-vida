import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { deleteClass, updateClass } from "@/lib/store";

const PatchClassSchema = z.object({
  name: z.string().trim().min(1).optional(),
  period: z.string().trim().optional(),
  institution: z.string().trim().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = PatchClassSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dados da turma inválidos." }, { status: 400 });
    }
    const updated = await updateClass(params.id, user.email, parsed.data);
    if (!updated) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });
    return NextResponse.json({ classGroup: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar turma." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const ok = await deleteClass(params.id, user.email);
  if (!ok) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
