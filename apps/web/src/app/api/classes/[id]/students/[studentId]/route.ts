import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { deleteOrArchiveStudent, updateStudent } from "@/lib/store";

const PatchStudentSchema = z.object({
  enrollmentCode: z.string().trim().min(1).optional(),
  fullName: z.string().trim().min(1).optional(),
  lookupPin: z.string().trim().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string; studentId: string } },
) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = PatchStudentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dados do aluno inválidos." }, { status: 400 });
    }
    const updated = await updateStudent(params.id, params.studentId, user.email, parsed.data);
    if (!updated) return NextResponse.json({ error: "Aluno não encontrado." }, { status: 404 });
    return NextResponse.json({ student: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao editar aluno." },
      { status: 400 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string; studentId: string } },
) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const result = await deleteOrArchiveStudent(params.id, params.studentId, user.email);
  if (!result) return NextResponse.json({ error: "Aluno não encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true, mode: result.mode });
}
