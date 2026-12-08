"use client";

import {
  getSessionMeta,
  listPendingSubmissions,
  markPendingError,
  pruneJobPacks,
  removePendingSubmission,
  saveJobPack,
  saveSessionMeta,
  type OfflineJobPack,
  type OfflinePendingSubmission,
} from "./offlineDb";
import {
  classifyOfflineSyncError,
  shouldAttemptAutoSync,
  type OfflineErrorReason,
} from "./offlineSyncRules";

export interface OmrWasmQuestionResult {
  order: number;
  type: "mc" | "tf" | "open";
  status: "marked_single" | "blank" | "multiple_marked" | "low_confidence" | "open";
  selectedIndices: number[];
  tfMarks: Array<"T" | "F" | "blank" | "multiple_marked">;
  maxPoints: number;
  earnedPoints: number;
  isCorrect: boolean;
  needsReview: boolean;
  fillRatios: number[];
}

export interface OmrWasmGradeResult {
  success: boolean;
  variationCode: string | null;
  jobCode: string | null;
  qrRaw: string | null;
  qrValid: boolean;
  qrReason: string | null;
  fiducialsFound: boolean;
  student: { id: string; code: string; name: string } | null;
  objectiveScore: number;
  maxObjectiveScore: number;
  needsReview: boolean;
  questions: OmrWasmQuestionResult[];
  annotatedImageBase64: string | null;
  warnings: string[];
}

export interface OmrWasmQuickDetectResult {
  qrFound: boolean;
  qrValid: boolean;
  variationCode: string | null;
  fiducialsFound: boolean;
  qrQuad: [[number, number], [number, number], [number, number], [number, number]] | null;
  fiducialQuad: [[number, number], [number, number], [number, number], [number, number]] | null;
  readyToCapture: boolean;
}

interface PendingReq {
  resolve: (json: string) => void;
  reject: (err: Error) => void;
}

let workerInstance: Worker | null = null;
let seq = 0;
const pendingRequests = new Map<string, PendingReq>();

function getWorker(): Worker {
  if (typeof window === "undefined") {
    throw new Error("Web Worker OMR disponível apenas no navegador.");
  }
  if (!workerInstance) {
    workerInstance = new Worker("/workers/omr.worker.js", { type: "module" });
    workerInstance.onmessage = (ev: MessageEvent<{ id: string; ok: boolean; resultJson?: string; error?: string }>) => {
      const { id, ok, resultJson, error } = ev.data || {};
      const handler = pendingRequests.get(id);
      if (!handler) return;
      pendingRequests.delete(id);
      if (ok) {
        handler.resolve(resultJson || "{}");
      } else {
        handler.reject(new Error(error || "Falha ao processar imagem no módulo OMR."));
      }
    };
    workerInstance.onerror = (ev) => {
      const msg = ev.message || "Erro no Web Worker OMR.";
      for (const [, handler] of pendingRequests) {
        handler.reject(new Error(msg));
      }
      pendingRequests.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

function callWorker(payload: Record<string, unknown>): Promise<string> {
  const id = `omr-${++seq}`;
  const worker = getWorker();
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    worker.postMessage({ id, ...payload });
  });
}

export async function warmupOmrWorker(): Promise<void> {
  await callWorker({ action: "warmup" });
}

export async function fileOrBlobToBytes(blob: Blob): Promise<Uint8Array> {
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

export async function gradeImageLocal(
  imageBytes: Uint8Array,
  options: { qrHmacSecret?: string | null; tfScoringMode?: "proportional" | "all_or_nothing" },
): Promise<OmrWasmGradeResult> {
  let secret = options.qrHmacSecret ?? undefined;
  if (!secret) {
    const meta = await getSessionMeta();
    if (meta?.qrVerificationKey) secret = meta.qrVerificationKey;
  }
  const resultJson = await callWorker({
    action: "grade",
    imageBytes,
    optionsJson: JSON.stringify({
      qrHmacSecret: secret || null,
      tfScoringMode: options.tfScoringMode || "proportional",
    }),
  });
  return JSON.parse(resultJson) as OmrWasmGradeResult;
}

export async function detectQrAndFiducialsLocal(
  imageBytes: Uint8Array,
  qrHmacSecret?: string | null,
): Promise<OmrWasmQuickDetectResult> {
  let secret = qrHmacSecret ?? undefined;
  if (!secret) {
    const meta = await getSessionMeta();
    if (meta?.qrVerificationKey) secret = meta.qrVerificationKey;
  }
  const resultJson = await callWorker({
    action: "detect",
    imageBytes,
    qrHmacSecret: secret || "",
  });
  return JSON.parse(resultJson) as OmrWasmQuickDetectResult;
}

export async function submitOfflineItemToServer(
  item: OfflinePendingSubmission,
): Promise<{
  ok: boolean;
  status?: number;
  permanent?: boolean;
  reason?: OfflineErrorReason;
  error?: string;
}> {
  const res = await fetch(`/api/jobs/${item.jobId}/grade-offline`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientSubmissionId: item.clientSubmissionId,
      variationCode: item.variationCode,
      qrRaw: item.qrRaw,
      studentId: item.studentId,
      studentName: item.studentName,
      enrollmentCode: item.enrollmentCode,
      objectiveScore: item.objectiveScore,
      discursiveScore: item.discursiveScore,
      needsReview: item.needsReview,
      detectedAnswers: item.detectedAnswers,
      annotatedImageBase64: item.annotatedImageBase64,
    }),
  });

  if (res.ok) {
    return { ok: true, status: res.status };
  }
  let serverMessage: string | undefined;
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) serverMessage = data.error;
  } catch {}
  const classified = classifyOfflineSyncError(res.status, serverMessage);
  return {
    ok: false,
    status: res.status,
    permanent: classified.permanent,
    reason: classified.reason,
    error: classified.message,
  };
}

let syncInFlight: Promise<{ sent: number; failed: number; skippedPermanent: number }> | null = null;

export function syncPendingQueue(): Promise<{
  sent: number;
  failed: number;
  skippedPermanent: number;
}> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return { sent: 0, failed: 0, skippedPermanent: 0 };
    }
    const items = await listPendingSubmissions();
    let sent = 0;
    let failed = 0;
    let skippedPermanent = 0;
    for (const item of items) {
      if (!shouldAttemptAutoSync(item)) {
        skippedPermanent += 1;
        continue;
      }
      try {
        const result = await submitOfflineItemToServer(item);
        if (result.ok) {
          await removePendingSubmission(item.clientSubmissionId);
          sent += 1;
        } else {
          await markPendingError(item.clientSubmissionId, result.error || "Falha no envio", {
            permanent: result.permanent,
            reason: result.reason,
          });
          failed += 1;
        }
      } catch (err) {
        await markPendingError(
          item.clientSubmissionId,
          err instanceof Error ? err.message : "Sem conexão com o servidor.",
          { permanent: false, reason: "transient" },
        );
        failed += 1;
      }
    }
    return { sent, failed, skippedPermanent };
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

export async function prefetchOfflineSessionAndJobs(maxJobs = 12): Promise<{
  email: string | null;
  cachedJobs: number;
  removedJobs: number;
}> {
  const meRes = await fetch("/api/auth/me", { cache: "no-store" });
  if (!meRes.ok) {
    return { email: null, cachedJobs: 0, removedJobs: 0 };
  }
  const me = (await meRes.json()) as {
    authenticated: boolean;
    user?: { email?: string };
    qrVerificationKey?: string;
  };
  const email = me.user?.email || null;
  if (email && me.qrVerificationKey) {
    await saveSessionMeta(email, me.qrVerificationKey);
  }

  const jobsRes = await fetch("/api/jobs", { cache: "no-store" });
  if (!jobsRes.ok) {
    return { email, cachedJobs: 0, removedJobs: 0 };
  }
  const jobsData = (await jobsRes.json()) as { jobs: Array<{ id: string }> };
  const activeJobs = jobsData.jobs || [];
  const removedJobs = await pruneJobPacks(activeJobs.map((j) => j.id));

  let cachedJobs = 0;
  for (const job of activeJobs.slice(0, maxJobs)) {
    try {
      const packRes = await fetch(`/api/jobs/${job.id}/offline-pack`, { cache: "no-store" });
      if (!packRes.ok) continue;
      const pack = (await packRes.json()) as {
        job: {
          id: string;
          publicJobCode: string;
          title: string;
          tfScoringMode: "proportional" | "all_or_nothing";
          isAnswerSheetOnly: boolean;
          totalVariations: number;
        };
        students: OfflineJobPack["students"];
        variations: OfflineJobPack["variations"];
      };
      await saveJobPack({
        jobId: pack.job.id,
        publicJobCode: pack.job.publicJobCode,
        title: pack.job.title,
        tfScoringMode: pack.job.tfScoringMode,
        isAnswerSheetOnly: pack.job.isAnswerSheetOnly,
        totalVariations: pack.job.totalVariations,
        students: pack.students,
        variations: pack.variations,
        cachedAt: new Date().toISOString(),
      });
      cachedJobs += 1;
    } catch {
      // Continua nos demais lotes
    }
  }

  // Garante pagina /corrigir e recursos WASM aquecidos no Service Worker
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({
      type: "CACHE_URLS",
      urls: ["/corrigir", "/correcoes", "/avaliacoes"],
    });
  }
  void warmupOmrWorker().catch(() => undefined);

  return { email, cachedJobs, removedJobs };
}
