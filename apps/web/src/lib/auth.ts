import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

export const SESSION_COOKIE_NAME = "mpmv_session";

const PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateVariationPin(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += PIN_ALPHABET[crypto.randomInt(0, PIN_ALPHABET.length)]!;
  }
  return out;
}

export function getAllowedTeacherEmail(): string {
  return (process.env.ALLOWED_TEACHER_EMAIL || "dev.magary@gmail.com").trim().toLowerCase();
}

export function getQrHmacSecret(): string {
  return (
    process.env.QR_HMAC_SECRET ||
    "troque-por-um-segredo-hex-forte-de-64-caracteres"
  ).trim();
}

function getSessionSigningSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.QR_HMAC_SECRET ||
    "mpmv-dev-session-secret-change-me"
  );
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.LOCAL_DEV_MODE !== "true",
  );
}

export interface SessionUser {
  email: string;
  mode: "local" | "supabase";
}

export function createSignedSessionToken(email: string, ttlSeconds = 60 * 60 * 24 * 14): string {
  const payload = {
    email: email.toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifySignedSessionToken(token: string | undefined | null): SessionUser | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  const body = parts[0];
  const sig = parts[1];
  if (!body || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(body)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      email?: string;
      exp?: number;
    };
    if (!parsed.email || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (parsed.email.toLowerCase() !== getAllowedTeacherEmail()) {
      return null;
    }
    return { email: parsed.email.toLowerCase(), mode: "local" };
  } catch {
    return null;
  }
}

export async function getAuthenticatedTeacher(req?: NextRequest): Promise<SessionUser | null> {
  // 1. Suporta Authorization: Bearer <token> para o app Mobile Expo e chamadas API
  const authHeader = req?.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    const localBearer = verifySignedSessionToken(bearer);
    if (localBearer) return localBearer;
  }

  // 2. Cookie local assinado (LOCAL_DEV_MODE=true ou fallback dev)
  const cookieToken = req
    ? req.cookies.get(SESSION_COOKIE_NAME)?.value
    : cookies().get(SESSION_COOKIE_NAME)?.value;
  const localUser = verifySignedSessionToken(cookieToken);
  if (localUser) return localUser;

  // 3. Supabase Auth SSR quando configurado
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const cookieStore = cookies();
      const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
          cookies: {
            getAll() {
              return cookieStore.getAll();
            },
            setAll() {
              // Somente leitura nesta verificacao
            },
          },
        },
      );
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email && user.email.toLowerCase() === getAllowedTeacherEmail()) {
        return { email: user.email.toLowerCase(), mode: "supabase" };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function verifyLocalCredentials(email: string, password: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail !== getAllowedTeacherEmail()) {
    return false;
  }
  const expectedPass = (process.env.LOCAL_TEACHER_PASSWORD || "dev-local-123").trim();
  return password === expectedPass;
}
