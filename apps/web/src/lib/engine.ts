import type { ExamLayoutConfig, TFScoringMode } from "@mpmv/core";
import type { HeaderConfig } from "./types";

export function getExamEngineUrl(): string {
  return (process.env.EXAM_ENGINE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
}

function getEngineHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const secret = process.env.EXAM_ENGINE_SECRET?.trim();
  if (secret) {
    headers["X-Engine-Secret"] = secret;
  }
  return headers;
}

export interface EngineVariationInput {
  variationIndex: number;
  variationCode: string;
  qrText?: string;
  student?: { id: string; code: string; name: string } | null;
  questions: Array<{
    order: number;
    questionId: string;
    type: "mc" | "tf" | "open";
    points: number;
    stemText: string;
    stemDoc?: unknown;
    options: Array<{ id: string; text: string; doc?: unknown; isCorrect: boolean }>;
    discursiveLines: number;
    drawingBoxLines: number;
  }>;
}

export interface EngineCompilePayload {
  examTitle: string;
  totalScore: number;
  tfScoringMode: TFScoringMode;
  resultPortalUrl: string;
  header: HeaderConfig;
  layout: ExamLayoutConfig;
  variations: EngineVariationInput[];
  pageNumberingPerVariation?: boolean;
  watermarkMode?: "none" | "hourly_educational" | "demo";
  watermarkLabel?: string;
}

export interface EngineAnswerSheetsPayload {
  examTitle: string;
  instructions?: string;
  totalScore: number;
  header: HeaderConfig;
  layout: ExamLayoutConfig;
  questionsSpec: Array<{
    order: number;
    type: "mc" | "tf" | "open";
    points: number;
    nItems: number;
  }>;
  variations: Array<{
    variationIndex: number;
    variationCode: string;
    qrText?: string;
    student?: { id: string; code: string; name: string } | null;
    questions: [];
  }>;
  watermarkMode?: "none" | "hourly_educational" | "demo";
  watermarkLabel?: string;
}

async function fetchWithColdStartRetry(url: string, init: RequestInit): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.status !== 502 && res.status !== 503) {
        return res;
      }
      lastErr = new Error(`Exam Engine indisponível (${res.status})`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  throw lastErr instanceof Error ? lastErr : new Error("Falha ao conectar com Exam Engine.");
}

export async function callEngineCompilePdf(
  payload: EngineCompilePayload,
): Promise<{ buffer: ArrayBuffer; pageCount: number; compileMs: number }> {
  const res = await fetchWithColdStartRetry(`${getExamEngineUrl()}/v1/pdf/compile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getEngineHeaders(),
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Exam Engine PDF erro (${res.status}): ${errText}`);
  }
  const buffer = await res.arrayBuffer();
  return {
    buffer,
    pageCount: Number(res.headers.get("X-Page-Count") || "1"),
    compileMs: Number(res.headers.get("X-Compile-Ms") || "0"),
  };
}

export async function callEnginePreviewPages(
  payload: EngineCompilePayload,
  maxPages = 6,
): Promise<{
  base64Png: string;
  pages: string[];
  pageCount: number;
  renderedPages: number;
  compileMs: number;
}> {
  const res = await fetchWithColdStartRetry(
    `${getExamEngineUrl()}/v1/pdf/preview?output=json&maxPages=${maxPages}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getEngineHeaders(),
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Exam Engine Preview erro (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    pageCount: number;
    renderedPages: number;
    compileMs: number;
    pages: string[];
  };
  return {
    base64Png: data.pages[0] || "",
    pages: data.pages,
    pageCount: data.pageCount,
    renderedPages: data.renderedPages,
    compileMs: data.compileMs,
  };
}

export async function callEnginePreviewPng(
  payload: EngineCompilePayload,
): Promise<{ base64Png: string; pageCount: number; compileMs: number }> {
  const res = await fetchWithColdStartRetry(`${getExamEngineUrl()}/v1/pdf/preview?output=png`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getEngineHeaders(),
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Exam Engine Preview erro (${res.status}): ${errText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return {
    base64Png: `data:image/png;base64,${buf.toString("base64")}`,
    pageCount: Number(res.headers.get("X-Page-Count") || "1"),
    compileMs: Number(res.headers.get("X-Compile-Ms") || "0"),
  };
}

export async function callEngineAnswerSheetsPdf(
  payload: EngineAnswerSheetsPayload,
): Promise<{ buffer: ArrayBuffer; pageCount: number }> {
  const res = await fetchWithColdStartRetry(`${getExamEngineUrl()}/v1/pdf/answer-sheets`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getEngineHeaders(),
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Exam Engine Só Gabarito erro (${res.status}): ${errText}`);
  }
  return {
    buffer: await res.arrayBuffer(),
    pageCount: Number(res.headers.get("X-Page-Count") || "1"),
  };
}

export interface EngineOmrResponse {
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
  questions: Array<{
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
  }>;
  annotatedImageBase64: string | null;
  warnings: string[];
}

export async function callEngineOmrGrade(params: {
  fileBlob: Blob;
  fileName: string;
  qrHmacSecret: string;
  tfScoringMode?: TFScoringMode;
  questionsSpec?: unknown[];
  answerKey?: unknown[];
}): Promise<EngineOmrResponse> {
  const form = new FormData();
  form.append("file", params.fileBlob, params.fileName);
  form.append("qrHmacSecret", params.qrHmacSecret);
  if (params.tfScoringMode) {
    form.append("tfScoringMode", params.tfScoringMode);
  }
  if (params.questionsSpec) {
    form.append("questionsSpecJson", JSON.stringify(params.questionsSpec));
  }
  if (params.answerKey) {
    form.append("answerKeyJson", JSON.stringify(params.answerKey));
  }

  const res = await fetchWithColdStartRetry(`${getExamEngineUrl()}/v1/omr/grade`, {
    method: "POST",
    headers: getEngineHeaders(),
    body: form,
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Exam Engine OMR erro (${res.status}): ${errText}`);
  }
  return (await res.json()) as EngineOmrResponse;
}
