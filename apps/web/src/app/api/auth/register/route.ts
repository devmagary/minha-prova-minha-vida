import { NextResponse, type NextRequest } from "next/server";
import {
  createSignedSessionToken,
  getQrHmacSecret,
  isEmailAllowlistEnforced,
  isStrictProductionAuth,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { checkTeacherEmailAllowed } from "@/lib/accessControl";
import { registerLocalUser } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
    if (isStrictProductionAuth()) {
      return NextResponse.json(
        { error: "Em produção, o acesso é exclusivo via Entrar com o Google." },
        { status: 403 },
      );
    }

    const body = (await req.json()) as {
      email?: string;
      password?: string;
      displayName?: string;
    };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";
    const displayName = (body.displayName || "").trim();

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "A senha deve ter pelo menos 6 caracteres." },
        { status: 400 },
      );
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

    const user = await registerLocalUser({ email, password, displayName });
    const token = createSignedSessionToken(user.email);
    const res = NextResponse.json(
      {
        ok: true,
        email: user.email,
        displayName: user.displayName,
        token,
        qrVerificationKey: getQrHmacSecret(),
        mode: "local",
      },
      { status: 201 },
    );
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao criar conta." },
      { status: 400 },
    );
  }
}
