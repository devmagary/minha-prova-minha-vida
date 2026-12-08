import { NextResponse, type NextRequest } from "next/server";
import {
  createSignedSessionToken,
  getQrHmacSecret,
  isEmailAllowlistEnforced,
  isStrictProductionAuth,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { checkTeacherEmailAllowed } from "@/lib/accessControl";
import { authenticateLocalUser } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
    if (isStrictProductionAuth()) {
      return NextResponse.json(
        { error: "Em produção, o acesso é exclusivo via Entrar com o Google." },
        { status: 403 },
      );
    }

    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }

    if (isEmailAllowlistEnforced()) {
      const allowed = await checkTeacherEmailAllowed(email);
      if (!allowed) {
        return NextResponse.json(
          {
            error:
              "Este e-mail não está autorizado. Use sua conta @enova.educacao.ba.gov.br ou solicite liberação ao administrador.",
          },
          { status: 403 },
        );
      }
    }

    if (!authenticateLocalUser(email, password)) {
      return NextResponse.json({ error: "E-mail ou senha inválidos." }, { status: 401 });
    }

    const token = createSignedSessionToken(email);
    const res = NextResponse.json({
      ok: true,
      email,
      token,
      qrVerificationKey: getQrHmacSecret(),
      mode: "local",
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Requisição de login inválida." }, { status: 400 });
  }
}
