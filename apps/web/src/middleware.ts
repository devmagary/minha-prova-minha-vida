import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/resultado", "/auth/callback"];

function isPublicPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.startsWith("/manifest.webmanifest") ||
    pathname.startsWith("/sw.js") ||
    pathname.startsWith("/wasm/") ||
    pathname.startsWith("/workers/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/icon.png" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/public/")
  ) {
    return true;
  }
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function getEdgeSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || process.env.QR_HMAC_SECRET || "").trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production" && process.env.LOCAL_DEV_MODE !== "true") {
    return "";
  }
  return "mpmv-dev-session-secret-change-me";
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function constantTimeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyLocalCookieHmacEdge(token: string | undefined): Promise<boolean> {
  if (!token || !token.includes(".")) return false;
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return false;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return false;

  const secret = getEdgeSessionSecret();
  if (!secret) return false;

  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, enc.encode(body));
    const expectedSig = bytesToBase64Url(new Uint8Array(mac));
    if (!constantTimeStringEqual(sig, expectedSig)) {
      return false;
    }

    const base64 = body.replace(/-/g, "+").replace(/_/g, "/");
    const pad = "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(base64 + pad)) as { email?: string; exp?: number };
    return Boolean(decoded.email && decoded.exp && decoded.exp > Math.floor(Date.now() / 1000));
  } catch {
    return false;
  }
}

function hasSupabaseSessionCookie(req: NextRequest): boolean {
  return req.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token") && Boolean(c.value));
}

function resolveCorsOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const trimmed = origin.trim();
  try {
    const u = new URL(trimmed);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
      return trimmed;
    }
  } catch {
    return null;
  }
  const extra = (process.env.ALLOWED_MOBILE_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(trimmed)) return trimmed;
  return null;
}

function applyApiCorsHeaders(res: NextResponse, origin: string | null): NextResponse {
  const allowed = resolveCorsOrigin(origin);
  if (allowed) {
    res.headers.set("Access-Control-Allow-Origin", allowed);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.headers.set("Access-Control-Max-Age", "86400");
  }
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const origin = req.headers.get("origin");

  if (pathname.startsWith("/api/")) {
    if (req.method === "OPTIONS") {
      return applyApiCorsHeaders(new NextResponse(null, { status: 204 }), origin);
    }
    return applyApiCorsHeaders(NextResponse.next(), origin);
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const localCookie = req.cookies.get("mpmv_session")?.value;
  if ((await verifyLocalCookieHmacEdge(localCookie)) || hasSupabaseSessionCookie(req)) {
    return NextResponse.next();
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest\\.webmanifest|sw\\.js|wasm/|workers/|icons/).*)"],
};
