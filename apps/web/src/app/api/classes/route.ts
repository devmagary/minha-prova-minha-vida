import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { createClass, listClasses } from "@/lib/store";

export const dynamic = "force-dynamic";

const CreateClassSchema = z.object({
  name: z.string().trim().min(1, "Nome da turma é obrigatório."),
  period: z.string().trim().default(""),
  institution: z.string().trim().default(""),
});

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const classes = await listClasses(user.email);
  return NextResponse.json({ classes });
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = CreateClassSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Dados inválidos." }, { status: 400 });
    }
    const created = await createClass({
      ownerEmail: user.email,
      name: parsed.data.name,
      period: parsed.data.period,
      institution: parsed.data.institution,
    });
    return NextResponse.json({ classGroup: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao criar turma." },
      { status: 400 },
    );
  }
}
