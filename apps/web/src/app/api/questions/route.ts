import { NextResponse, type NextRequest } from "next/server";
import { QuestionSchema } from "@mpmv/core";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { createQuestion, listQuestions } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const url = req.nextUrl;
  const scopeParam = url.searchParams.get("scope");
  const scope = scopeParam === "group" || scopeParam === "all" ? scopeParam : "mine";
  const items = await listQuestions(user.email, {
    q: url.searchParams.get("q") || undefined,
    type: url.searchParams.get("type") || undefined,
    level: url.searchParams.get("level") || undefined,
    subject: url.searchParams.get("subject") || undefined,
    scope,
  });
  return NextResponse.json({ questions: items });
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = QuestionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados da questão inválidos.", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const q = parsed.data;
    const created = await createQuestion({
      shortCode: q.shortCode,
      ownerEmail: user.email,
      type: q.type,
      language: q.language,
      level: q.level,
      author: q.author,
      year: q.year,
      courses: q.courses,
      subjects: q.subjects,
      stemText: q.stemText,
      stemDoc: q.stemDoc ?? {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: q.stemText }] }],
      },
      options: q.options,
      discursiveLines: q.discursiveLines,
      drawingBoxLines: q.drawingBoxLines,
      tfScoringDefault: q.tfScoringDefault,
    });
    return NextResponse.json({ question: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao criar questão." },
      { status: 400 },
    );
  }
}
