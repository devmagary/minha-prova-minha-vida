import * as SQLite from "expo-sqlite";
import { Directory, File, Paths } from "expo-file-system";

export interface StoredConfigEntry {
  key: string;
  value: string;
}

export interface StoredQueuedScan {
  id: string;
  photo_uri: string;
  qr_raw: string;
  variation_code: string;
  job_code: string;
  student_id: string | null;
  discursive_score: number;
  status: "pending" | "synced" | "error";
  result_json: string | null;
  error_message: string | null;
  created_at: string;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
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

export async function getAllConfigEntries(): Promise<StoredConfigEntry[]> {
  const db = await getDb();
  return db.getAllAsync<StoredConfigEntry>("SELECT key, value FROM app_config");
}

export async function setConfigEntry(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

export async function persistQueuePhoto(tempUri: string, id: string): Promise<string> {
  const folder = new Directory(Paths.document, "omr-queue");
  if (!folder.exists) {
    folder.create({ intermediates: true, idempotent: true });
  }
  const src = new File(tempUri);
  const dest = new File(folder, `${id}.jpg`);
  await src.copy(dest);
  return dest.uri;
}

export async function readPhotoAsBase64(photoUri: string): Promise<string> {
  if (photoUri.startsWith("data:")) {
    return photoUri.includes(",") ? photoUri.split(",").pop() || "" : photoUri;
  }
  const normalized =
    photoUri.startsWith("file://") || photoUri.startsWith("content://")
      ? photoUri
      : `file://${photoUri}`;
  const file = new File(normalized);
  return file.base64();
}

export async function insertQueueRow(row: StoredQueuedScan): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO scan_queue (id, photo_uri, qr_raw, variation_code, job_code, student_id, discursive_score, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.photo_uri,
      row.qr_raw,
      row.variation_code,
      row.job_code,
      row.student_id,
      row.discursive_score,
      row.status,
      row.created_at,
    ],
  );
}

export async function listQueueRows(): Promise<StoredQueuedScan[]> {
  const db = await getDb();
  return db.getAllAsync<StoredQueuedScan>(
    "SELECT * FROM scan_queue ORDER BY created_at DESC LIMIT 200",
  );
}

export async function listPendingQueueRows(): Promise<StoredQueuedScan[]> {
  const db = await getDb();
  return db.getAllAsync<StoredQueuedScan>(
    "SELECT * FROM scan_queue WHERE status IN ('pending', 'error') ORDER BY created_at ASC",
  );
}

export async function markQueueRowSynced(id: string, resultJson: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE scan_queue SET status = 'synced', result_json = ?, error_message = NULL WHERE id = ?",
    [resultJson, id],
  );
}

export async function markQueueRowError(id: string, errorMessage: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE scan_queue SET status = 'error', error_message = ? WHERE id = ?",
    [errorMessage, id],
  );
}

export async function resetQueueRowPending(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE scan_queue SET status = 'pending', error_message = NULL WHERE id = ?",
    [id],
  );
}

export async function deleteSyncedQueueRows(): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM scan_queue WHERE status = 'synced'");
}
