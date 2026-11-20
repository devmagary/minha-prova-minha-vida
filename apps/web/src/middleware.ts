import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/resultado"];

function isPublicPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/public/")
  ) {
    return true;
  }
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function hasValidLocalCookieEdge(token: string | undefined): boolean {
  if (!token || !token.includes(".")) return false;
  try {
    const body = token.split(".")[0];
    if (!body) return false;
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

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // API routes fazem validacao criptografica completa via getAuthenticatedTeacher()
  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  const localCookie = req.cookies.get("mpmv_session")?.value;
  if (hasValidLocalCookieEdge(localCookie) || hasSupabaseSessionCookie(req)) {
    return NextResponse.next();
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
