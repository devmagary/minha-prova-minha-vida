import { NextResponse, type NextRequest } from "next/server";
import {
  buildGoogleAuthUrl,
  createSignedOAuthStateToken,
  generatePkcePair,
  GOOGLE_OAUTH_COOKIE_NAME,
  resolveAppOrigin,
} from "@/lib/googleOAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const origin = resolveAppOrigin(req);

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/login?error=google_not_configured", origin));
  }

  const { state, codeVerifier, codeChallenge } = generatePkcePair();
  const stateToken = createSignedOAuthStateToken(state, codeVerifier, 600);
  const redirectUri = `${origin}/auth/callback`;
  const googleUrl = buildGoogleAuthUrl({
    clientId,
    redirectUri,
    state,
    codeChallenge,
  });

  const res = NextResponse.redirect(googleUrl);
  res.cookies.set(GOOGLE_OAUTH_COOKIE_NAME, stateToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
