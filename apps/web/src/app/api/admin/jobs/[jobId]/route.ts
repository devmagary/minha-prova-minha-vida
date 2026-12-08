import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { adminDeletePrintJob, adminGetPrintJobDetails } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const details = await adminGetPrintJobDetails(params.jobId);
  if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });
  return NextResponse.json(details);
}

export async function DELETE(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const deleted = await adminDeletePrintJob(params.jobId);
  if (!deleted) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
