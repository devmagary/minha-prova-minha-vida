import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import NetInfo from "@react-native-community/netinfo";
import { uploadOmrPhoto } from "./api";
import { getMobileDb } from "./settings";

export interface QueuedScanRecord {
  id: string;
  photoUri: string;
  qrRaw: string;
  variationCode: string;
  jobCode: string;
  studentId: string | null;
  discursiveScore: number;
  status: "pending" | "synced" | "error";
  resultJson: string | null;
  errorMessage: string | null;
  createdAt: string;
}

function makeId(): string {
  return `scan_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

async function persistPhotoLocally(tempUri: string, id: string): Promise<string> {
  const baseDir = FileSystem.documentDirectory;
  if (!baseDir) return tempUri;
  const folder = `${baseDir}omr-queue/`;
  const info = await FileSystem.getInfoAsync(folder);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  }
  const dest = `${folder}${id}.jpg`;
  await FileSystem.copyAsync({ from: tempUri, to: dest });
  return dest;
}

export async function enqueueOfflineScan(params: {
  photoUri: string;
  qrRaw: string;
  variationCode: string;
  jobCode: string;
  studentId?: string | null;
  discursiveScore?: number;
}): Promise<QueuedScanRecord> {
  const id = makeId();
  const savedUri = await persistPhotoLocally(params.photoUri, id);
  const now = new Date().toISOString();
  const db = await getMobileDb();
  await db.runAsync(
    `INSERT INTO scan_queue (id, photo_uri, qr_raw, variation_code, job_code, student_id, discursive_score, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [
      id,
      savedUri,
      params.qrRaw,
      params.variationCode,
      params.jobCode,
      params.studentId ?? null,
      params.discursiveScore ?? 0,
      now,
    ],
  );
  return {
    id,
    photoUri: savedUri,
    qrRaw: params.qrRaw,
    variationCode: params.variationCode,
    jobCode: params.jobCode,
    studentId: params.studentId ?? null,
    discursiveScore: params.discursiveScore ?? 0,
    status: "pending",
    resultJson: null,
    errorMessage: null,
    createdAt: now,
  };
}

export async function listQueuedScans(): Promise<QueuedScanRecord[]> {
  if (Platform.OS === "web") return [];
  const db = await getMobileDb();
  const rows = await db.getAllAsync<{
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
  }>("SELECT * FROM scan_queue ORDER BY created_at DESC LIMIT 200");

  return rows.map((r) => ({
    id: r.id,
    photoUri: r.photo_uri,
    qrRaw: r.qr_raw,
    variationCode: r.variation_code,
    jobCode: r.job_code,
    studentId: r.student_id,
    discursiveScore: r.discursive_score,
    status: r.status,
    resultJson: r.result_json,
    errorMessage: r.error_message,
    createdAt: r.created_at,
  }));
}

let syncInFlight = false;

export async function syncPendingScans(): Promise<{ synced: number; failed: number }> {
  if (Platform.OS === "web") return { synced: 0, failed: 0 };
  if (syncInFlight) return { synced: 0, failed: 0 };
  const net = await NetInfo.fetch();
  if (!net.isConnected) return { synced: 0, failed: 0 };

  syncInFlight = true;
  let synced = 0;
  let failed = 0;

  try {
    const db = await getMobileDb();
    const pending = await db.getAllAsync<{
      id: string;
      photo_uri: string;
      job_code: string;
      student_id: string | null;
      discursive_score: number;
    }>(
      "SELECT id, photo_uri, job_code, student_id, discursive_score FROM scan_queue WHERE status IN ('pending', 'error') ORDER BY created_at ASC",
    );

    for (const item of pending) {
      try {
        const res = await uploadOmrPhoto({
          jobCode: item.job_code,
          photoUri: item.photo_uri,
          studentId: item.student_id,
          discursiveScore: item.discursive_score,
        });
        await db.runAsync(
          "UPDATE scan_queue SET status = 'synced', result_json = ?, error_message = NULL WHERE id = ?",
          [JSON.stringify(res.submission), item.id],
        );
        synced += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao enviar";
        await db.runAsync(
          "UPDATE scan_queue SET status = 'error', error_message = ? WHERE id = ?",
          [msg, item.id],
        );
        failed += 1;
      }
    }
  } finally {
    syncInFlight = false;
  }

  return { synced, failed };
}

export async function retrySingleQueuedScan(id: string): Promise<void> {
  if (Platform.OS === "web") return;
  const db = await getMobileDb();
  await db.runAsync("UPDATE scan_queue SET status = 'pending', error_message = NULL WHERE id = ?", [id]);
  await syncPendingScans();
}

export async function clearSyncedScans(): Promise<void> {
  if (Platform.OS === "web") return;
  const db = await getMobileDb();
  await db.runAsync("DELETE FROM scan_queue WHERE status = 'synced'");
}
