import { Platform } from "react-native";
import * as SQLite from "expo-sqlite";

export interface AppSettings {
  apiBaseUrl: string;
  authToken: string;
  teacherEmail: string;
  qrHmacSecret: string;
}

const WEB_STORAGE_KEY = "mpmv_mobile_settings_v1";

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

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getMobileDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("mpmv_mobile.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS app_config (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS scan_queue (
          id TEXT PRIMARY KEY NOT NULL,
          photo_uri TEXT NOT NULL,
          qr_raw TEXT NOT NULL,
          variation_code TEXT NOT NULL,
          job_code TEXT NOT NULL,
          student_id TEXT,
          discursive_score REAL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending',
          result_json TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function loadAppSettings(): Promise<AppSettings> {
  if (Platform.OS === "web") {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(WEB_STORAGE_KEY) : null;
      const parsed = raw ? (JSON.parse(raw) as Partial<AppSettings>) : {};
      return {
        apiBaseUrl: parsed.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl,
        authToken: parsed.authToken || DEFAULT_SETTINGS.authToken,
        teacherEmail: parsed.teacherEmail || DEFAULT_SETTINGS.teacherEmail,
        qrHmacSecret: parsed.qrHmacSecret || DEFAULT_SETTINGS.qrHmacSecret,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
  const db = await getMobileDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM app_config",
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    apiBaseUrl: map.get("apiBaseUrl") || DEFAULT_SETTINGS.apiBaseUrl,
    authToken: map.get("authToken") || DEFAULT_SETTINGS.authToken,
    teacherEmail: map.get("teacherEmail") || DEFAULT_SETTINGS.teacherEmail,
    qrHmacSecret: map.get("qrHmacSecret") || DEFAULT_SETTINGS.qrHmacSecret,
  };
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  if (Platform.OS === "web") {
    const current = await loadAppSettings();
    const next: AppSettings = {
      ...current,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(next));
    }
    return next;
  }
  const db = await getMobileDb();
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    await db.runAsync(
      "INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [k, String(v)],
    );
  }
  return loadAppSettings();
}
