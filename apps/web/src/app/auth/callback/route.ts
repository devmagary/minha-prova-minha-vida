import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { checkTeacherEmailAllowed } from "@/lib/accessControl";
import { upsertTeacherProfile } from "@/lib/store";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");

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

  const allowed = await checkTeacherEmailAllowed(email);
  if (!allowed) {
    await supabase.auth.signOut().catch(() => undefined);
    const deniedUrl = new URL("/login", req.url);
    deniedUrl.searchParams.set("error", "unauthorized_email");
    deniedUrl.searchParams.set("email", email);
    const deniedRes = NextResponse.redirect(deniedUrl);
    deniedRes.cookies.delete(SESSION_COOKIE_NAME);
    return deniedRes;
  }

  const meta = (data.user?.user_metadata || {}) as { full_name?: string; name?: string };
  const displayName = (meta.full_name || meta.name || email.split("@")[0] || "Professor").trim();
  await upsertTeacherProfile(email, displayName, true).catch(() => undefined);

  const token = createSignedSessionToken(email);
  const res = NextResponse.redirect(new URL("/avaliacoes", req.url));
  cookiesToSet.forEach(({ name, value, options }) => {
    res.cookies.set(name, value, options as Parameters<typeof res.cookies.set>[2]);
  });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
