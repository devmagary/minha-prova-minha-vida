import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { isAdminEmail, parseAllowedEmailDomains, parseCsvList } from "@mpmv/core";

export const SESSION_COOKIE_NAME = "mpmv_session";

const PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateVariationPin(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += PIN_ALPHABET[crypto.randomInt(0, PIN_ALPHABET.length)]!;
  }
  return out;
}

function isStrictProductionEnv(): boolean {
  return process.env.NODE_ENV === "production" && process.env.LOCAL_DEV_MODE !== "true";
}

export function getAllowedTeacherEmail(): string {
  const configured = (process.env.ALLOWED_TEACHER_EMAIL || "").trim().toLowerCase();
  if (configured) return configured;
  return isStrictProductionEnv() ? "" : "professor@local.dev";
}

export function getAdminEmails(): string[] {
  const fromEnv = parseCsvList(process.env.ADMIN_EMAILS);
  if (fromEnv.length > 0) return Array.from(new Set(fromEnv));
  if (!isStrictProductionEnv()) {
    const fallback = getAllowedTeacherEmail();
    return fallback ? [fallback] : [];
  }
  return [];
}

export function isEmailAdmin(email: string): boolean {
  return isAdminEmail(email, getAdminEmails());
}

export function getAllowedEmailDomains(): string[] {
  return parseAllowedEmailDomains(process.env.ALLOWED_EMAIL_DOMAINS);
}

export function isEmailAllowlistEnforced(): boolean {
  return isSupabaseConfigured() || process.env.ENFORCE_EMAIL_ALLOWLIST === "true";
}

export function getQrHmacSecret(): string {
  const configured = (process.env.QR_HMAC_SECRET || "").trim();
  if (configured) return configured;
  if (isStrictProductionEnv()) {
    throw new Error("QR_HMAC_SECRET obrigatorio em producao.");
  }
  return "troque-por-um-segredo-hex-forte-de-64-caracteres";
}

export function getSessionSigningSecret(): string {
  const configured = (process.env.SESSION_SECRET || process.env.QR_HMAC_SECRET || "").trim();
  if (configured) return configured;
  if (isStrictProductionEnv()) {
    throw new Error("SESSION_SECRET ou QR_HMAC_SECRET obrigatorio em producao.");
  }
  return "mpmv-dev-session-secret-change-me";
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.LOCAL_DEV_MODE !== "true",
  );
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.LOCAL_DEV_MODE !== "true",
  );
}

export function isStrictProductionAuth(): boolean {
  return isSupabaseConfigured() || isGoogleOAuthConfigured();
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPasswordScrypt(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(":", 2);
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hashHex, "hex");
  return derived.length === target.length && crypto.timingSafeEqual(derived, target);
}

export interface SessionUser {
  email: string;
  mode: "local" | "supabase";
  isAdmin: boolean;
}

export function createSignedSessionToken(email: string, ttlSeconds = 60 * 60 * 24 * 14): string {
  const payload = {
    email: email.trim().toLowerCase(),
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
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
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
    const normalizedEmail = parsed.email.trim().toLowerCase();
    return {
      email: normalizedEmail,
      mode: "local",
      isAdmin: isEmailAdmin(normalizedEmail),
    };
  } catch {
    return null;
  }
}

export async function getAuthenticatedTeacher(req?: NextRequest): Promise<SessionUser | null> {
  const authHeader = req?.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    const localBearer = verifySignedSessionToken(bearer);
    if (localBearer) return localBearer;

    // Suporta JWT direto do Supabase Auth (Google OAuth no Mobile Expo)
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      try {
        const client = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        );
        const {
          data: { user },
        } = await client.auth.getUser(bearer);
        if (user?.email) {
          const em = user.email.toLowerCase();
          return { email: em, mode: "supabase", isAdmin: isEmailAdmin(em) };
        }
      } catch {
        // segue verificacao por cookie
      }
    }
  }

  const cookieToken = req
    ? req.cookies.get(SESSION_COOKIE_NAME)?.value
    : cookies().get(SESSION_COOKIE_NAME)?.value;
  const localUser = verifySignedSessionToken(cookieToken);
  if (localUser) return localUser;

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
            setAll() {},
          },
        },
      );
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email) {
        const em = user.email.toLowerCase();
        return { email: em, mode: "supabase", isAdmin: isEmailAdmin(em) };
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
