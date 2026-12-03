import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  createSignedSessionToken,
  getQrHmacSecret,
  isSupabaseConfigured,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { registerLocalUser } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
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
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName || email.split("@")[0] },
        },
      });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      const token = createSignedSessionToken(email);
      const res = NextResponse.json(
        {
          ok: true,
          email,
          token,
          qrVerificationKey: getQrHmacSecret(),
          mode: "supabase",
          needsEmailConfirmation: !data.session,
        },
        { status: 201 },
      );
      cookiesToSet.forEach(({ name, value, options }) => {
        res.cookies.set(name, value, options as Parameters<typeof res.cookies.set>[2]);
      });
      if (data.session) {
        res.cookies.set(SESSION_COOKIE_NAME, token, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 14,
        });
      }
      return res;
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
