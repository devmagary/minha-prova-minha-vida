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
    status: "pending_review" | "confirmed";
  };
  omr: {
    needsReview: boolean;
    warnings: string[];
  };
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const settings = await loadAppSettings();
  const headers = new Headers(init.headers);
  if (settings.authToken) {
    headers.set("Authorization", `Bearer ${settings.authToken}`);
  }
  return fetch(`${settings.apiBaseUrl}${path}`, {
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
  const res = await fetch(`${base}/api/auth/login`, {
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
}): Promise<{ ok: boolean; token?: string; email?: string; error?: string; needsEmailConfirmation?: boolean }> {
  const base = params.apiBaseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/auth/register`, {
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
  const res = await fetch(`${base}/api/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: params.email,
      newPassword: params.newPassword,
    }),
  });
  return (await res.json()) as { ok: boolean; message?: string; error?: string };
}

export async function fetchJobs(): Promise<MobileJobItem[]> {
  const res = await apiFetch("/api/jobs");
  if (!res.ok) throw new Error("Falha ao listar lotes de avaliações.");
  const data = (await res.json()) as { jobs: MobileJobItem[] };
  return data.jobs;
}

export async function fetchJobStudents(jobCode: string): Promise<MobileStudentItem[]> {
  const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobCode)}`);
  if (!res.ok) throw new Error("Falha ao carregar lista de alunos.");
  const data = (await res.json()) as { students: MobileStudentItem[] };
  return data.students;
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
  studentId?: string | null;
  discursiveScore?: number;
}): Promise<MobileSubmissionResponse> {
  const form = new FormData();
  form.append(
    "file",
    {
      uri: params.photoUri,
      name: "cartao-omr.jpg",
      type: "image/jpeg",
    } as unknown as Blob,
  );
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
