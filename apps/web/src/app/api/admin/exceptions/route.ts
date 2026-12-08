import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import {
  addAllowedTeacherException,
  removeAllowedTeacherException,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as { email?: string; note?: string };
    const email = (body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }
    const created = await addAllowedTeacherException({
      email,
      addedBy: user.email,
      note: body.note,
    });
    return NextResponse.json({ exception: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao liberar e-mail." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "Informe o e-mail a revogar." }, { status: 400 });
  }
  const removed = await removeAllowedTeacherException(email);
  if (!removed) {
    return NextResponse.json({ error: "Exceção não encontrada." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
