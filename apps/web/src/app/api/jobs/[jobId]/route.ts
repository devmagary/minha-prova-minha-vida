import { NextResponse, type NextRequest } from "next/server";
import { ReleasePolicySchema } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { deletePrintJob, getPrintJobDetails, listAllStudents, updateJobReleasePolicy } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const details = await getPrintJobDetails(params.jobId, user.email);
  if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

  const allStudents = await listAllStudents(user.email);
  return NextResponse.json({
    ...details,
    students: allStudents,
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = ReleasePolicySchema.safeParse({
      releaseLevel: body.releaseLevel,
      releaseAt: body.releaseAt ?? null,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Política de liberação inválida." }, { status: 400 });
    }
    const updated = await updateJobReleasePolicy(
      params.jobId,
      user.email,
      parsed.data.releaseLevel,
      parsed.data.releaseAt,
    );
    if (!updated) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });
    return NextResponse.json({ job: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar liberação." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const deleted = await deletePrintJob(params.jobId, user.email);
  if (!deleted) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
