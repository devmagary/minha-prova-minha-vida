import { Platform } from "react-native";
import type { ReleaseLevel } from "@mpmv/core";
import { readPhotoAsBase64 } from "./mobileStorage";
import { loadAppSettings, saveAppSettings } from "./settings";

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

export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

export function toFriendlyNetworkError(err: unknown, status?: number): string {
  if (status === 502 || status === 503 || status === 504) {
    return "O sistema está iniciando, aguarde alguns segundos e tente novamente.";
  }
  if (status === 401 || status === 403) {
    return "Sua sessão expirou. Entre novamente na sua conta.";
  }
  if (status === 413) {
    return "A foto ficou grande demais para envio. Tente novamente.";
  }
  if (status === 429) {
    return "Muitas correções em seguida. Aguarde um instante e tente novamente.";
  }
  if (status && status >= 400) {
    return "Não foi possível concluir esta ação agora. Verifique os dados e tente novamente.";
  }
  if (err instanceof ApiClientError) {
    return err.message;
  }
  const raw = err instanceof Error ? err.message.toLowerCase() : "";
  if (
    raw.includes("network") ||
    raw.includes("failed to fetch") ||
    raw.includes("timeout") ||
    raw.includes("abort")
  ) {
    return "Sem conexão com a internet no momento.";
  }
  return "Não foi possível concluir agora. Tente novamente.";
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
      if (res.status !== 502 && res.status !== 503 && res.status !== 504) {
        return res;
      }
      lastErr = new ApiClientError(
        "O sistema está iniciando, aguarde alguns segundos e tente novamente.",
        res.status,
      );
    } catch (err) {
      lastErr = err;
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 900));
    }
  }
  if (lastErr instanceof ApiClientError) throw lastErr;
  throw new Error(toFriendlyNetworkError(lastErr));
}

async function resolveBaseUrl(explicit?: string): Promise<string> {
  if (explicit && explicit.trim()) {
    return explicit.trim().replace(/\/+$/, "");
  }
  const settings = await loadAppSettings();
  return settings.apiBaseUrl;
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const settings = await loadAppSettings();
  const headers: Record<string, string> = {};
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(init.headers)) {
      for (const [key, value] of init.headers) {
        headers[key] = value;
      }
    } else {
      Object.assign(headers, init.headers);
    }
  }
  if (settings.authToken) {
    headers.Authorization = `Bearer ${settings.authToken}`;
  }
  return fetchWithRetry(`${settings.apiBaseUrl}${path}`, {
    ...init,
    headers,
  });
}

export async function loginTeacher(params: {
  apiBaseUrl?: string;
  email: string;
  password: string;
}): Promise<{
  ok: boolean;
  token?: string;
  email?: string;
  qrVerificationKey?: string;
  error?: string;
}> {
  const base = await resolveBaseUrl(params.apiBaseUrl);
  const res = await fetchWithRetry(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: params.email, password: params.password }),
  });
  const data = (await res.json()) as {
    ok: boolean;
    token?: string;
    email?: string;
    qrVerificationKey?: string;
    error?: string;
  };
  if (data.ok && data.qrVerificationKey) {
    await saveAppSettings({ qrHmacSecret: data.qrVerificationKey });
  }
  return data;
}

export async function registerTeacher(params: {
  apiBaseUrl?: string;
  email: string;
  password: string;
  displayName?: string;
}): Promise<{
  ok: boolean;
  token?: string;
  email?: string;
  qrVerificationKey?: string;
  error?: string;
  needsEmailConfirmation?: boolean;
}> {
  const base = await resolveBaseUrl(params.apiBaseUrl);
  const res = await fetchWithRetry(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: params.email,
      password: params.password,
      displayName: params.displayName,
    }),
  });
  const data = (await res.json()) as {
    ok: boolean;
    token?: string;
    email?: string;
    qrVerificationKey?: string;
    error?: string;
    needsEmailConfirmation?: boolean;
  };
  if (data.ok && data.qrVerificationKey) {
    await saveAppSettings({ qrHmacSecret: data.qrVerificationKey });
  }
  return data;
}

export async function requestPasswordReset(params: {
  apiBaseUrl?: string;
  email: string;
  newPassword?: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const base = await resolveBaseUrl(params.apiBaseUrl);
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

export async function testServerConnection(apiBaseUrl?: string): Promise<{
  ok: boolean;
  authenticated: boolean;
  email?: string;
  message: string;
}> {
  const settings = await loadAppSettings();
  const base = (apiBaseUrl?.trim() || settings.apiBaseUrl).replace(/\/+$/, "");
  const headers: Record<string, string> = {};
  if (settings.authToken) {
    headers.Authorization = `Bearer ${settings.authToken}`;
  }
  try {
    const res = await fetch(`${base}/api/auth/me`, { headers });
    if (res.ok) {
      const data = (await res.json()) as {
        user?: { email?: string };
        qrVerificationKey?: string;
      };
      if (data.qrVerificationKey) {
        await saveAppSettings({ qrHmacSecret: data.qrVerificationKey });
      }
      return {
        ok: true,
        authenticated: true,
        email: data.user?.email,
        message: "Conexão funcionando normalmente.",
      };
    }
    if (res.status === 401) {
      return {
        ok: true,
        authenticated: false,
        message: "Conexão ativa. Entre na sua conta para começar.",
      };
    }
    return {
      ok: false,
      authenticated: false,
      message: toFriendlyNetworkError(null, res.status),
    };
  } catch (err) {
    return {
      ok: false,
      authenticated: false,
      message: toFriendlyNetworkError(err),
    };
  }
}

export async function fetchJobs(): Promise<MobileJobItem[]> {
  const res = await apiFetch("/api/jobs");
  if (!res.ok) {
    throw new ApiClientError("Não foi possível carregar suas provas agora.", res.status);
  }
  const data = (await res.json()) as { jobs: MobileJobItem[] };
  return data.jobs;
}

export async function fetchJobDetails(jobIdOrCode: string): Promise<{
  job: MobileJobItem;
  variations: MobileVariationItem[];
  students: MobileStudentItem[];
}> {
  const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobIdOrCode)}`);
  if (!res.ok) {
    throw new ApiClientError("Não foi possível abrir os detalhes desta prova.", res.status);
  }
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
  if (!res.ok) {
    throw new ApiClientError("Não foi possível atualizar a liberação das notas.", res.status);
  }
}

export async function uploadOmrPhoto(params: {
  jobCode: string;
  photoUri: string;
  fileBlob?: Blob;
  fileBase64?: string;
  studentId?: string | null;
  discursiveScore?: number;
}): Promise<MobileSubmissionResponse> {
  let res: Response;
  if (Platform.OS !== "web" && !params.fileBlob) {
    const fileBase64 = params.fileBase64 || (await readPhotoAsBase64(params.photoUri));
    res = await apiFetch(`/api/jobs/${encodeURIComponent(params.jobCode)}/grade-upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileBase64,
        fileName: "cartao-resposta.jpg",
        studentId: params.studentId ?? null,
        discursiveScore: typeof params.discursiveScore === "number" ? params.discursiveScore : 0,
      }),
    });
  } else {
    const form = new FormData();
    if (params.fileBlob) {
      form.append("file", params.fileBlob, "cartao-resposta.jpg");
    } else {
      const fileRes = await fetch(params.photoUri);
      const blob = await fileRes.blob();
      form.append("file", blob, "cartao-resposta.jpg");
    }
    if (params.studentId) {
      form.append("studentId", params.studentId);
    }
    if (typeof params.discursiveScore === "number") {
      form.append("discursiveScore", String(params.discursiveScore));
    }
    res = await apiFetch(`/api/jobs/${encodeURIComponent(params.jobCode)}/grade-upload`, {
      method: "POST",
      body: form,
    });
  }
  const rawText = await res.text();
  let data: (MobileSubmissionResponse & { error?: string }) | null = null;
  try {
    data = rawText ? (JSON.parse(rawText) as MobileSubmissionResponse & { error?: string }) : null;
  } catch {
    data = null;
  }
  if (!res.ok || !data?.submission) {
    console.warn("[MPMV-UPLOAD]", {
      status: res.status,
      url: `/api/jobs/${params.jobCode}/grade-upload`,
      photoUri: params.photoUri,
      bodyPreview: rawText.slice(0, 300),
    });
    throw new ApiClientError(data?.error || toFriendlyNetworkError(null, res.status), res.status);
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
    throw new ApiClientError("Não foi possível salvar o aluno e a nota discursiva.", res.status);
  }
}
