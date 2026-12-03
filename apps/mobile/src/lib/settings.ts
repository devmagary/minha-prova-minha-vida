import { Platform } from "react-native";
import { getAllConfigEntries, setConfigEntry } from "./mobileStorage";

export interface AppSettings {
  apiBaseUrl: string;
  authToken: string;
  teacherEmail: string;
  qrHmacSecret: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  apiBaseUrl: (
    process.env.EXPO_PUBLIC_APP_URL ||
    (Platform.OS === "web" ? "http://localhost:3000" : "http://192.168.0.10:3000")
  ).replace(/\/+$/, ""),
  authToken: "",
  teacherEmail: "",
  qrHmacSecret:
    process.env.EXPO_PUBLIC_QR_HMAC_SECRET ||
    "troque-por-um-segredo-hex-forte-de-64-caracteres",
};

export async function loadAppSettings(): Promise<AppSettings> {
  const rows = await getAllConfigEntries();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    apiBaseUrl: map.get("apiBaseUrl") || DEFAULT_SETTINGS.apiBaseUrl,
    authToken: map.get("authToken") || DEFAULT_SETTINGS.authToken,
    teacherEmail: map.get("teacherEmail") || DEFAULT_SETTINGS.teacherEmail,
    qrHmacSecret: map.get("qrHmacSecret") || DEFAULT_SETTINGS.qrHmacSecret,
  };
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    await setConfigEntry(k, String(v));
  }
  return loadAppSettings();
}
