import NetInfo from "@react-native-community/netinfo";
import { uploadOmrPhoto } from "./api";
import {
  deleteSyncedQueueRows,
  insertQueueRow,
  listPendingQueueRows,
  listQueueRows,
  markQueueRowError,
  markQueueRowSynced,
  persistQueuePhoto,
  resetQueueRowPending,
} from "./mobileStorage";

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

const queueListeners = new Set<() => void>();

export function subscribeQueueChanges(listener: () => void): () => void {
  queueListeners.add(listener);
  return () => queueListeners.delete(listener);
}

function notifyQueueChanges(): void {
  for (const fn of queueListeners) {
    fn();
  }
}

function makeId(): string {
  return `scan_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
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
  const savedUri = await persistQueuePhoto(params.photoUri, id);
  const now = new Date().toISOString();
  await insertQueueRow({
    id,
    photo_uri: savedUri,
    qr_raw: params.qrRaw,
    variation_code: params.variationCode,
    job_code: params.jobCode,
    student_id: params.studentId ?? null,
    discursive_score: params.discursiveScore ?? 0,
    status: "pending",
    result_json: null,
    error_message: null,
    created_at: now,
  });
  notifyQueueChanges();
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
  const rows = await listQueueRows();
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

export async function getPendingQueueCount(): Promise<number> {
  const pending = await listPendingQueueRows();
  return pending.length;
}

let syncInFlight = false;

export async function syncPendingScans(): Promise<{ synced: number; failed: number }> {
  if (syncInFlight) return { synced: 0, failed: 0 };
  const webOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (webOffline) return { synced: 0, failed: 0 };
  const net = await NetInfo.fetch();
  if (net.isConnected === false) return { synced: 0, failed: 0 };

  syncInFlight = true;
  let synced = 0;
  let failed = 0;

  try {
    const pending = await listPendingQueueRows();
    for (const item of pending) {
      try {
        const res = await uploadOmrPhoto({
          jobCode: item.job_code,
          photoUri: item.photo_uri,
          studentId: item.student_id,
          discursiveScore: item.discursive_score,
        });
        await markQueueRowSynced(item.id, JSON.stringify(res.submission));
        synced += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao enviar";
        await markQueueRowError(item.id, msg);
        failed += 1;
      }
    }
  } finally {
    syncInFlight = false;
    notifyQueueChanges();
  }

  return { synced, failed };
}

export async function retrySingleQueuedScan(id: string): Promise<void> {
  await resetQueueRowPending(id);
  notifyQueueChanges();
  await syncPendingScans();
}

export async function clearSyncedScans(): Promise<void> {
  await deleteSyncedQueueRows();
  notifyQueueChanges();
}
