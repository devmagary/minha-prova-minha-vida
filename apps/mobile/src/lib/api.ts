import { Platform } from "react-native";
import type { ReleaseLevel } from "@mpmv/core";
import { loadAppSettings } from "./settings";

export interface MobileJobItem {
  id: string;
  publicJobCode: string;
  title: string;
  totalVariations: number;
  submissionCount: number;
  releaseLevel: ReleaseLevel;
  releaseAt: string | null;
  isAnswerSheetOnly: boolean;
}

export interface MobileStudentItem {
  id: string;
  enrollmentCode: string;
  fullName: string;
  lookupPin?: string | null;
}

export interface MobileVariationItem {
  id: string;
  variationIndex: number;
  variationCode: string;
  variationPin?: string | null;
  studentId: string | null;
}

export interface MobileSubmissionResponse {
  submission: {
    id: string;
    variationCode: string;
    studentId: string | null;
    objectiveScore: number;
    discursiveScore: number;
    finalScore: number;
    maxScore: number;
    scanImageBase64?: string | null;
    status: "pending_review" | "confirmed";
  };
  omr: {
    needsReview: boolean;
    warnings: string[];
    annotatedImageBase64?: string | null;
  };
}

async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  attempts = 2,
): Promise<Response> {
  let lastErr: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status !== 502 && res.status !== 503) {
        return res;
      }
      lastErr = new Error(`Servidor acordando (${res.status}).`);
    } catch (err) {
      lastErr = err;
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 900));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Falha de rede ao conectar ao servidor.");
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const settings = await loadAppSettings();
  const headers = new Headers(init.headers);
  if (settings.authToken) {
    headers.set("Authorization", `Bearer ${settings.authToken}`);
  }
  return fetchWithRetry(`${settings.apiBaseUrl}${path}`, {
    ...init,
    headers,
  });
}

export async function loginTeacher(params: {
  apiBaseUrl: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; token?: string; email?: string; error?: string }> {
  const base = params.apiBaseUrl.replace(/\/+$/, "");
  const res = await fetchWithRetry(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: params.email, password: params.password }),
  });
  return (await res.json()) as { ok: boolean; token?: string; email?: string; error?: string };
}

export async function registerTeacher(params: {
  apiBaseUrl: string;
  email: string;
  password: string;
  displayName?: string;
}): Promise<{
  ok: boolean;
  token?: string;
  email?: string;
  error?: string;
  needsEmailConfirmation?: boolean;
}> {
  const base = params.apiBaseUrl.replace(/\/+$/, "");
  const res = await fetchWithRetry(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: params.email,
      password: params.password,
      displayName: params.displayName,
    }),
  });
  return (await res.json()) as {
    ok: boolean;
    token?: string;
    email?: string;
    error?: string;
    needsEmailConfirmation?: boolean;
  };
}

export async function requestPasswordReset(params: {
  apiBaseUrl: string;
  email: string;
  newPassword?: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const base = params.apiBaseUrl.replace(/\/+$/, "");
  const res = await fetchWithRetry(`${base}/api/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: params.email,
      newPassword: params.newPassword,
    }),
  });
  return (await res.json()) as { ok: boolean; message?: string; error?: string };
}

export async function testServerConnection(apiBaseUrl: string): Promise<{
  ok: boolean;
  latencyMs: number;
  authenticated: boolean;
  email?: string;
  message: string;
}> {
  const base = apiBaseUrl.trim().replace(/\/+$/, "");
  const settings = await loadAppSettings();
  const headers: Record<string, string> = {};
  if (settings.authToken) {
    headers.Authorization = `Bearer ${settings.authToken}`;
  }
  const t0 = Date.now();
  try {
    const res = await fetch(`${base}/api/auth/me`, { headers });
    const latencyMs = Date.now() - t0;
    if (res.ok) {
      const data = (await res.json()) as { user?: { email?: string } };
      return {
        ok: true,
        latencyMs,
        authenticated: true,
        email: data.user?.email,
        message: `Conectado (${latencyMs}ms) · Sessão ativa (${data.user?.email || "professor"}).`,
      };
    }
    if (res.status === 401) {
      return {
        ok: true,
        latencyMs,
        authenticated: false,
        message: `Servidor acessível (${latencyMs}ms), faça login para autenticar.`,
      };
    }
    return {
      ok: false,
      latencyMs,
      authenticated: false,
      message: `Servidor respondeu HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      authenticated: false,
      message: err instanceof Error ? err.message : "Falha ao alcançar o servidor.",
    };
  }
}

export async function fetchJobs(): Promise<MobileJobItem[]> {
  const res = await apiFetch("/api/jobs");
  if (!res.ok) throw new Error(`Falha ao listar lotes de avaliações (HTTP ${res.status}).`);
  const data = (await res.json()) as { jobs: MobileJobItem[] };
  return data.jobs;
}

export async function fetchJobDetails(jobIdOrCode: string): Promise<{
  job: MobileJobItem;
  variations: MobileVariationItem[];
  students: MobileStudentItem[];
}> {
  const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobIdOrCode)}`);
  if (!res.ok) throw new Error(`Falha ao carregar detalhes do lote (HTTP ${res.status}).`);
  return (await res.json()) as {
    job: MobileJobItem;
    variations: MobileVariationItem[];
    students: MobileStudentItem[];
  };
}

export async function fetchJobStudents(jobCode: string): Promise<MobileStudentItem[]> {
  const data = await fetchJobDetails(jobCode);
  const jobStudentIds = new Set(
    data.variations
      .map((v) => v.studentId)
      .filter((id): id is string => Boolean(id)),
  );
  const scoped =
    jobStudentIds.size > 0
      ? data.students.filter((s) => jobStudentIds.has(s.id))
      : data.students;
  const seen = new Set<string>();
  const unique: MobileStudentItem[] = [];
  for (const st of scoped) {
    const key = `${st.enrollmentCode.trim().toLowerCase()}::${st.fullName.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(st);
  }
  return unique;
}

export async function updateJobRelease(
  jobIdOrCode: string,
  releaseLevel: ReleaseLevel,
): Promise<void> {
  const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobIdOrCode)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ releaseLevel, releaseAt: null }),
  });
  if (!res.ok) throw new Error("Falha ao atualizar política de liberação.");
}

export async function uploadOmrPhoto(params: {
  jobCode: string;
  photoUri: string;
  fileBlob?: Blob;
  studentId?: string | null;
  discursiveScore?: number;
}): Promise<MobileSubmissionResponse> {
  const form = new FormData();
  if (params.fileBlob) {
    form.append("file", params.fileBlob, "cartao-omr.jpg");
  } else if (Platform.OS === "web") {
    const fileRes = await fetch(params.photoUri);
    const blob = await fileRes.blob();
    form.append("file", blob, "cartao-omr.jpg");
  } else {
    form.append(
      "file",
      {
        uri: params.photoUri,
        name: "cartao-omr.jpg",
        type: "image/jpeg",
      } as unknown as Blob,
    );
  }
  if (params.studentId) {
    form.append("studentId", params.studentId);
  }
  if (typeof params.discursiveScore === "number") {
    form.append("discursiveScore", String(params.discursiveScore));
  }

  const res = await apiFetch(`/api/jobs/${encodeURIComponent(params.jobCode)}/grade-upload`, {
    method: "POST",
    body: form,
  });
  const data = (await res.json()) as MobileSubmissionResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data;
}

export async function patchSubmissionManual(
  submissionId: string,
  patch: { studentId?: string | null; discursiveScore?: number },
): Promise<void> {
  const res = await apiFetch(`/api/submissions/${encodeURIComponent(submissionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...patch,
      status: "confirmed",
    }),
  });
  if (!res.ok) {
    throw new Error("Falha ao salvar vínculo/nota discursiva.");
  }
}
