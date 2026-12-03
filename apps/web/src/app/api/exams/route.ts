import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { LAYOUT_PRESET_IDS } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { createExam, listExams } from "@/lib/store";

export const dynamic = "force-dynamic";

const CreateExamSchema = z.object({
  title: z.string().trim().min(1, "Título da avaliação é obrigatório."),
  preset: z.enum(LAYOUT_PRESET_IDS).optional(),
});

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const scopeParam = req.nextUrl.searchParams.get("scope");
  const scope = scopeParam === "mine" || scopeParam === "group" ? scopeParam : "all";
  const exams = await listExams(user.email, scope);
  return NextResponse.json({ exams });
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = CreateExamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Dados inválidos." }, { status: 400 });
    }
    const exam = await createExam({
      ownerEmail: user.email,
      title: parsed.data.title,
      preset: parsed.data.preset,
    });
    return NextResponse.json({ exam }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao criar avaliação." },
      { status: 400 },
    );
  }
}
