import { NextResponse, type NextRequest } from "next/server";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { checkTeacherEmailAllowed } from "@/lib/accessControl";
import {
  GOOGLE_OAUTH_COOKIE_NAME,
  resolveAppOrigin,
  verifySignedOAuthStateToken,
} from "@/lib/googleOAuth";
import { upsertTeacherProfile } from "@/lib/store";

export const dynamic = "force-dynamic";

function redirectToLoginError(
  origin: string,
  errorCode: string,
  extraParams?: Record<string, string>,
): NextResponse {
  const url = new URL("/login", origin);
  url.searchParams.set("error", errorCode);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }
  }
  const res = NextResponse.redirect(url);
  res.cookies.delete(GOOGLE_OAUTH_COOKIE_NAME);
  return res;
}

export async function GET(req: NextRequest) {
  const origin = resolveAppOrigin(req);
  const googleError = req.nextUrl.searchParams.get("error");
  if (googleError) {
    return redirectToLoginError(
      origin,
      googleError === "access_denied" ? "oauth_denied" : "oauth",
    );
  }

  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const stateCookie = req.cookies.get(GOOGLE_OAUTH_COOKIE_NAME)?.value;
  const parsedState = verifySignedOAuthStateToken(stateCookie);

  if (!code || !stateParam || !parsedState || parsedState.state !== stateParam) {
    return redirectToLoginError(origin, "oauth_state");
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return redirectToLoginError(origin, "google_not_configured");
  }

  const redirectUri = `${origin}/auth/callback`;
  const tokenEndpoint = (
    process.env.GOOGLE_TOKEN_ENDPOINT || "https://oauth2.googleapis.com/token"
  ).trim();
  const userInfoEndpoint = (
    process.env.GOOGLE_USERINFO_ENDPOINT || "https://openidconnect.googleapis.com/v1/userinfo"
  ).trim();

  try {
    const tokenRes = await fetch(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: parsedState.codeVerifier,
      }),
      cache: "no-store",
    });

    if (!tokenRes.ok) {
      return redirectToLoginError(origin, "oauth");
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return redirectToLoginError(origin, "oauth");
    }

    const userRes = await fetch(userInfoEndpoint, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      cache: "no-store",
    });
    if (!userRes.ok) {
      return redirectToLoginError(origin, "oauth");
    }

    const profile = (await userRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const email = (profile.email || "").trim().toLowerCase();
    if (!email || profile.email_verified === false) {
      return redirectToLoginError(origin, "oauth");
    }

    const allowed = await checkTeacherEmailAllowed(email);
    if (!allowed) {
      const deniedRes = redirectToLoginError(origin, "unauthorized_email", { email });
      deniedRes.cookies.delete(SESSION_COOKIE_NAME);
      return deniedRes;
    }

    const displayName = (profile.name || email.split("@")[0] || "Professor").trim();
    await upsertTeacherProfile(email, displayName, true).catch(() => undefined);

    const sessionToken = createSignedSessionToken(email);
    const res = NextResponse.redirect(new URL("/avaliacoes", origin));
    res.cookies.delete(GOOGLE_OAUTH_COOKIE_NAME);
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch {
    return redirectToLoginError(origin, "oauth");
  }
}
