import * as SQLite from "expo-sqlite";

export interface AppSettings {
  apiBaseUrl: string;
  authToken: string;
  teacherEmail: string;
  qrHmacSecret: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  apiBaseUrl:
    (process.env.EXPO_PUBLIC_APP_URL || "http://192.168.0.10:3000").replace(/\/+$/, ""),
  authToken: "",
  teacherEmail: "dev.magary@gmail.com",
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
