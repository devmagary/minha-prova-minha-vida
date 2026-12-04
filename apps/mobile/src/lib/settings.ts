import Constants from "expo-constants";
import { Platform } from "react-native";
import { getAllConfigEntries, setConfigEntry } from "./mobileStorage";

export const PRODUCTION_DEFAULT_API_URL =
  "https://minha-prova-minha-vida-thauan-silvas-projects.vercel.app";
const DEFAULT_INTERNAL_QR_KEY = "troque-por-um-segredo-hex-forte-de-64-caracteres";

export interface AppSettings {
  apiBaseUrl: string;
  authToken: string;
  teacherEmail: string;
  qrHmacSecret: string;
  hasCustomApiUrl?: boolean;
}

export function resolveDefaultApiBaseUrl(opts?: {
  envUrl?: string;
  platformOs?: string;
  hostUri?: string | null;
  webHostname?: string | null;
  webOrigin?: string | null;
  isDev?: boolean;
}): string {
  const envUrl = (opts?.envUrl ?? process.env.EXPO_PUBLIC_APP_URL ?? "").trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }

  const osName = opts?.platformOs ?? Platform.OS;
  if (osName === "web") {
    const hostname =
      opts?.webHostname ??
      (typeof window !== "undefined" ? window.location.hostname : null);
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return `http://${hostname}:3000`;
    }
    const origin =
      opts?.webOrigin ??
      (typeof window !== "undefined" ? window.location.origin : null);
    if (origin && origin.startsWith("http")) {
      return origin.replace(/\/+$/, "");
    }
    return "http://localhost:3000";
  }

  const devMode = opts?.isDev ?? (typeof __DEV__ !== "undefined" ? __DEV__ : false);
  const hostUri = opts?.hostUri ?? Constants?.expoConfig?.hostUri ?? null;
  if (devMode && hostUri) {
    const host = hostUri.split(":")[0]?.trim();
    if (host && host !== "undefined") {
      return `http://${host}:3000`;
    }
  }

  return PRODUCTION_DEFAULT_API_URL;
}

export async function loadAppSettings(): Promise<AppSettings> {
  const rows = await getAllConfigEntries();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const customUrl = (map.get("customApiBaseUrl") || "").trim();
  const storedUrl = (map.get("apiBaseUrl") || "").trim();
  const effectiveUrl = (customUrl || storedUrl || resolveDefaultApiBaseUrl()).replace(/\/+$/, "");

  return {
    apiBaseUrl: effectiveUrl,
    authToken: map.get("authToken") || "",
    teacherEmail: map.get("teacherEmail") || "",
    qrHmacSecret:
      map.get("qrHmacSecret") ||
      (process.env.EXPO_PUBLIC_QR_HMAC_SECRET || DEFAULT_INTERNAL_QR_KEY).trim(),
    hasCustomApiUrl: Boolean(customUrl),
  };
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || k === "hasCustomApiUrl") continue;
    await setConfigEntry(k, String(v));
  }
  return loadAppSettings();
}

export async function saveDeveloperApiUrl(customUrl: string | null): Promise<AppSettings> {
  const cleaned = customUrl ? customUrl.trim().replace(/\/+$/, "") : "";
  await setConfigEntry("customApiBaseUrl", cleaned);
  if (!cleaned) {
    await setConfigEntry("apiBaseUrl", "");
  }
  return loadAppSettings();
}
