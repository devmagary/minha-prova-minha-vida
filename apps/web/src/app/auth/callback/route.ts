import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const mobileRedirect = req.nextUrl.searchParams.get("mobile_redirect");

  if (!code || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.redirect(new URL("/login?error=oauth", req.url));
  }

  const cookiesToSet: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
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

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const email = data.user?.email?.trim().toLowerCase();
  if (error || !email) {
    return NextResponse.redirect(new URL("/login?error=oauth", req.url));
  }

  const token = createSignedSessionToken(email);
  if (mobileRedirect && mobileRedirect.startsWith("mpmv://")) {
    const target = `${mobileRedirect}?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
    return NextResponse.redirect(target);
  }

  const res = NextResponse.redirect(new URL("/avaliacoes", req.url));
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
