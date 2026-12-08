import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { adminDeleteExam, adminGetExamById } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const exam = await adminGetExamById(params.id);
  if (!exam) return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });
  return NextResponse.json({ exam });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const deleteJobs = req.nextUrl.searchParams.get("deleteJobs") === "true";
  const result = await adminDeleteExam(params.id, { deleteJobs });
  if (!result.deleted) {
    return NextResponse.json({ error: "Avaliação não encontrada." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, deletedJobIds: result.deletedJobIds });
}
