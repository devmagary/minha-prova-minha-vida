import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import {
  createOrGetExamGroup,
  getExamGroup,
  setExamGroupVisibility,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const group = await getExamGroup(params.id, user.email);
  return NextResponse.json({ group });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const group = await createOrGetExamGroup(params.id, user.email);
  if (!group) {
    return NextResponse.json(
      { error: "Somente o criador da avaliação pode gerar código de grupo." },
      { status: 403 },
    );
  }
  return NextResponse.json({ group }, { status: 201 });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = (await req.json()) as { shareQuestionsVisible?: boolean };
    const updated = await setExamGroupVisibility(
      params.id,
      user.email,
      Boolean(body.shareQuestionsVisible),
    );
    if (!updated) {
      return NextResponse.json(
        { error: "Grupo não encontrado ou apenas o criador pode alterar a visibilidade." },
        { status: 403 },
      );
    }
    return NextResponse.json({ group: updated });
  } catch {
    return NextResponse.json({ error: "Dados inválidos para visibilidade do grupo." }, { status: 400 });
  }
}
