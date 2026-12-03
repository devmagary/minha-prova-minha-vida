import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher, getQrHmacSecret } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    user,
    qrVerificationKey: getQrHmacSecret(),
  });
}
