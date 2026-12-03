import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { joinExamGroup } from "@/lib/store";

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as { inviteCode?: string };
    const inviteCode = (body.inviteCode || "").trim();
    if (!inviteCode) {
      return NextResponse.json({ error: "Informe o código de convite do grupo." }, { status: 400 });
    }
    const group = await joinExamGroup(inviteCode, user.email);
    if (!group) {
      return NextResponse.json({ error: "Código de grupo inválido ou não encontrado." }, { status: 404 });
    }
    return NextResponse.json({ group });
  } catch {
    return NextResponse.json({ error: "Falha ao entrar no grupo." }, { status: 400 });
  }
}
