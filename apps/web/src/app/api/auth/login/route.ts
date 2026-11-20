import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  createSignedSessionToken,
  getAllowedTeacherEmail,
  isSupabaseConfigured,
  SESSION_COOKIE_NAME,
  verifyLocalCredentials,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (!email || email !== getAllowedTeacherEmail()) {
      return NextResponse.json(
        { error: "E-mail não autorizado para o painel do professor." },
        { status: 403 },
      );
    }

    if (isSupabaseConfigured()) {
      const cookiesToSet: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
      const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          cookies: {
            getAll() {
              return req.cookies.getAll();
            },
            setAll(entries) {
              entries.forEach((entry) => cookiesToSet.push(entry));
            },
          },
        },
      );
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        return NextResponse.json({ error: "Credenciais inválidas no Supabase Auth." }, { status: 401 });
      }
      const token = createSignedSessionToken(email);
      const res = NextResponse.json({ ok: true, email, token, mode: "supabase" });
      cookiesToSet.forEach(({ name, value, options }) => {
        res.cookies.set(name, value, options as Parameters<typeof res.cookies.set>[2]);
      });
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 14,
      });
      return res;
    }

    if (!verifyLocalCredentials(email, password)) {
      return NextResponse.json({ error: "E-mail ou senha inválidos." }, { status: 401 });
    }

    const token = createSignedSessionToken(email);
    const res = NextResponse.json({ ok: true, email, token, mode: "local" });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Requisição de login inválida." }, { status: 400 });
  }
}
