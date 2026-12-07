import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { getExamEngineUrl } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const res = await fetch(`${getExamEngineUrl()}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    return NextResponse.json({ ok: res.ok, status: res.status });
  } catch {
    return NextResponse.json({ ok: false, status: 0 });
  }
}
