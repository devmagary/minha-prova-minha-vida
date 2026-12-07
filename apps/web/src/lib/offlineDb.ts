"use client";

export interface OfflineSessionMeta {
  key: "current";
  email: string;
  qrVerificationKey: string;
  updatedAt: string;
}

export interface OfflinePackStudent {
  id: string;
  classId: string;
  enrollmentCode: string;
  fullName: string;
}

export interface OfflinePackVariation {
  id: string;
  variationCode: string;
  variationIndex: number;
  variationPin: string | null;
  studentId: string | null;
  maxScore: number;
  maxObjectiveScore: number;
  hasDiscursive: boolean;
}

export interface OfflineJobPack {
  jobId: string;
  publicJobCode: string;
  title: string;
  tfScoringMode: "proportional" | "all_or_nothing";
  isAnswerSheetOnly: boolean;
  totalVariations: number;
  students: OfflinePackStudent[];
  variations: OfflinePackVariation[];
  cachedAt: string;
}

export interface OfflinePendingSubmission {
  clientSubmissionId: string;
  jobId: string;
  publicJobCode: string;
  variationCode: string;
  qrRaw: string | null;
  studentId: string | null;
  studentName: string | null;
  enrollmentCode: string | null;
  detectedAnswers: unknown[];
  objectiveScore: number;
  maxObjectiveScore: number;
  discursiveScore: number;
  needsReview: boolean;
  annotatedImageBase64: string | null;
  status: "pending" | "error";
  errorMessage?: string;
  createdAt: string;
}

const DB_NAME = "mpmv_offline_v2";
const DB_VERSION = 1;
const STORE_SESSION = "sessionMeta";
const STORE_JOBS = "jobPacks";
const STORE_QUEUE = "pendingQueue";

export const QUEUE_CHANGED_EVENT = "mpmv:queue-changed";

function notifyQueueChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(QUEUE_CHANGED_EVENT));
  }
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSION)) {
        db.createObjectStore(STORE_SESSION, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: "jobId" });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: "clientSubmissionId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSessionMeta(email: string, qrVerificationKey: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_SESSION, "readwrite");
  tx.objectStore(STORE_SESSION).put({
    key: "current",
    email,
    qrVerificationKey,
    updatedAt: new Date().toISOString(),
  } satisfies OfflineSessionMeta);
  await txDone(tx);
  notifyQueueChanged();
}

export async function getSessionMeta(): Promise<OfflineSessionMeta | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  const tx = db.transaction(STORE_SESSION, "readonly");
  const item = await reqResult<OfflineSessionMeta | undefined>(
    tx.objectStore(STORE_SESSION).get("current"),
  );
  return item ?? null;
}

export async function saveJobPack(pack: OfflineJobPack): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_JOBS, "readwrite");
  tx.objectStore(STORE_JOBS).put(pack);
  await txDone(tx);
  notifyQueueChanged();
}

export async function listJobPacks(): Promise<OfflineJobPack[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  const tx = db.transaction(STORE_JOBS, "readonly");
  const all = await reqResult<OfflineJobPack[]>(tx.objectStore(STORE_JOBS).getAll());
  return all.sort((a, b) => b.cachedAt.localeCompare(a.cachedAt));
}

export async function getJobPack(jobId: string): Promise<OfflineJobPack | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  const tx = db.transaction(STORE_JOBS, "readonly");
  const item = await reqResult<OfflineJobPack | undefined>(tx.objectStore(STORE_JOBS).get(jobId));
  return item ?? null;
}

export async function enqueueOfflineSubmission(item: OfflinePendingSubmission): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  tx.objectStore(STORE_QUEUE).put(item);
  await txDone(tx);
  notifyQueueChanged();
}

export async function listPendingSubmissions(): Promise<OfflinePendingSubmission[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  const tx = db.transaction(STORE_QUEUE, "readonly");
  const all = await reqResult<OfflinePendingSubmission[]>(tx.objectStore(STORE_QUEUE).getAll());
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removePendingSubmission(clientSubmissionId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  tx.objectStore(STORE_QUEUE).delete(clientSubmissionId);
  await txDone(tx);
  notifyQueueChanged();
}

export async function markPendingError(clientSubmissionId: string, message: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  const store = tx.objectStore(STORE_QUEUE);
  const existing = await reqResult<OfflinePendingSubmission | undefined>(store.get(clientSubmissionId));
  if (existing) {
    store.put({
      ...existing,
      status: "error",
      errorMessage: message,
    });
  }
  await txDone(tx);
  notifyQueueChanged();
}

export async function countPendingSubmissions(): Promise<number> {
  const db = await openOfflineDb();
  if (!db) return 0;
  const tx = db.transaction(STORE_QUEUE, "readonly");
  return reqResult<number>(tx.objectStore(STORE_QUEUE).count());
}

export async function clearAllOfflineData(): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    const tx = db.transaction([STORE_SESSION, STORE_JOBS, STORE_QUEUE], "readwrite");
    tx.objectStore(STORE_SESSION).clear();
    tx.objectStore(STORE_JOBS).clear();
    tx.objectStore(STORE_QUEUE).clear();
    await txDone(tx);
  }
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "CLEAR_USER_CACHE" });
  }
  notifyQueueChanged();
}
