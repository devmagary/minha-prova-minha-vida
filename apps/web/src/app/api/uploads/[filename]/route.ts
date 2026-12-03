import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { readLocalUploadFile } from "@/lib/mediaStorage";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { filename: string } },
) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const found = readLocalUploadFile(params.filename);
  if (!found) {
    return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(found.buffer), {
    status: 200,
    headers: {
      "Content-Type": found.contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
