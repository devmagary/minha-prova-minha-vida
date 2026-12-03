import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured } from "@/lib/auth";
import { resetLocalUserPassword } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; newPassword?: string };
    const email = (body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }

    if (isSupabaseConfigured()) {
      const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          cookies: {
            getAll() {
              return req.cookies.getAll();
            },
            setAll() {},
          },
        },
      );
      const origin = req.nextUrl.origin;
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/login`,
      });
      return NextResponse.json({
        ok: true,
        message: "Se este e-mail estiver cadastrado, enviaremos o link de recuperação.",
      });
    }

    const result = resetLocalUserPassword(email, body.newPassword);
    return NextResponse.json({
      ok: true,
      updated: result.updated,
      message: result.updated
        ? "Senha redefinida no modo local. Você já pode entrar com a nova senha."
        : "Solicitação registrada no modo local (para redefinir localmente, informe a nova senha com 6+ caracteres).",
    });
  } catch {
    return NextResponse.json({ error: "Falha ao processar recuperação de senha." }, { status: 400 });
  }
}
