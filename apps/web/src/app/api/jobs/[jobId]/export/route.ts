import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { getPrintJobDetails } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const details = await getPrintJobDetails(params.jobId, user.email);
  if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

  const format = (req.nextUrl.searchParams.get("format") || "xlsx").toLowerCase();
  const pinByVarId = new Map(details.variations.map((v) => [v.id, v.variationPin || ""]));
  const rows = details.submissions.map((s) => ({
    CodigoProva: s.variationCode,
    PinDaProva: pinByVarId.get(s.variationId) || "",
    Matricula: s.enrollmentCode || "",
    Aluno: s.studentName || "Avulsa (sem vínculo)",
    NotaObjetiva: s.objectiveScore,
    NotaDiscursiva: s.discursiveScore,
    NotaFinal: s.finalScore,
    NotaMaxima: s.maxScore,
    Status: s.status === "confirmed" ? "Confirmada" : "Revisão Pendente",
    CorrigidaEm: s.gradedAt,
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Notas");

  if (format === "csv") {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="notas-${details.job.publicJobCode}.csv"`,
      },
    });
  }

  const xlsxBuf = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new NextResponse(new Uint8Array(xlsxBuf), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="notas-${details.job.publicJobCode}.xlsx"`,
    },
  });
}
