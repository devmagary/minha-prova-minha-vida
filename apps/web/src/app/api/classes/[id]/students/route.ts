import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { listStudentsByClass, upsertStudentsBulk } from "@/lib/store";

export const dynamic = "force-dynamic";

function extractField(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const key of keys) {
    const norm = key.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
    if (candidates.some((c) => norm === c)) {
      return String(row[key] ?? "").trim();
    }
  }
  for (const key of keys) {
    const norm = key.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
    if (candidates.some((c) => norm.includes(c))) {
      return String(row[key] ?? "").trim();
    }
  }
  return "";
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const students = await listStudentsByClass(params.id, user.email);
  return NextResponse.json({ students });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const contentType = req.headers.get("content-type") || "";
    const entries: Array<{ enrollmentCode: string; fullName: string; lookupPin?: string | null }> = [];

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Envie um arquivo CSV ou XLSX." }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const workbook = XLSX.read(buf, { type: "buffer" });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        return NextResponse.json({ error: "Planilha vazia." }, { status: 400 });
      }
      const sheet = workbook.Sheets[firstSheetName]!;
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      for (const row of rows) {
        let enrollmentCode = extractField(row, ["matricula", "enrollment", "codigo", "ra", "id"]);
        let fullName = extractField(row, ["nome", "name", "aluno", "estudante"]);
        const lookupPin = extractField(row, ["pin", "senha", "token"]);
        if (
          /[a-zA-ZÀ-ÿ]/.test(enrollmentCode) &&
          !/^\d+$/.test(enrollmentCode) &&
          /^\d[\d.\-/]*$/.test(fullName)
        ) {
          const tmp = enrollmentCode;
          enrollmentCode = fullName;
          fullName = tmp;
        }
        if (enrollmentCode && fullName) {
          entries.push({ enrollmentCode, fullName, lookupPin: lookupPin || null });
        }
      }
    } else {
      const body = (await req.json()) as {
        enrollmentCode?: string;
        fullName?: string;
        lookupPin?: string;
        students?: Array<{ enrollmentCode: string; fullName: string; lookupPin?: string }>;
      };
      if (Array.isArray(body.students)) {
        for (const s of body.students) {
          if (s.enrollmentCode && s.fullName) {
            entries.push({
              enrollmentCode: s.enrollmentCode,
              fullName: s.fullName,
              lookupPin: s.lookupPin ?? null,
            });
          }
        }
      } else if (body.enrollmentCode && body.fullName) {
        entries.push({
          enrollmentCode: body.enrollmentCode,
          fullName: body.fullName,
          lookupPin: body.lookupPin ?? null,
        });
      }
    }

    if (entries.length === 0) {
      return NextResponse.json(
        { error: "Nenhum aluno válido encontrado (use colunas 'matricula' e 'nome')." },
        { status: 400 },
      );
    }

    const students = await upsertStudentsBulk(params.id, user.email, entries);
    return NextResponse.json({ importedCount: students.length, students }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao importar alunos." },
      { status: 400 },
    );
  }
}
