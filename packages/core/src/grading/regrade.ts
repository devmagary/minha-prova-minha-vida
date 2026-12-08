import type { TFScoringMode } from "../schemas/question";
import type { AnswerKeyQuestion } from "./evaluator";

export interface DetectedAnswerRecord {
  order: number;
  type: "mc" | "tf" | "open";
  status: string;
  selectedIndices?: number[];
  tfMarks?: Array<"T" | "F" | "blank" | "multiple_marked">;
  maxPoints?: number;
  earnedPoints?: number;
  isCorrect?: boolean;
  needsReview?: boolean;
  fillRatios?: number[];
  manualOverride?: boolean;
}

export interface QuestionOverrideInput {
  order: number;
  selectedIndices?: number[];
  tfMarks?: Array<"T" | "F" | "blank">;
}

function roundCents(value: number): number {
  return Math.round(value * 100);
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

function parseExistingDetected(raw: unknown): DetectedAnswerRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.order !== "number") return null;
  const type = obj.type === "tf" || obj.type === "open" ? obj.type : "mc";
  const selectedIndices = Array.isArray(obj.selectedIndices)
    ? obj.selectedIndices.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0)
    : undefined;
  const tfMarks = Array.isArray(obj.tfMarks)
    ? obj.tfMarks.map((m) =>
        m === "T" || m === "F" || m === "multiple_marked" ? m : ("blank" as const),
      )
    : undefined;
  const fillRatios = Array.isArray(obj.fillRatios)
    ? obj.fillRatios.filter((n): n is number => typeof n === "number")
    : undefined;

  return {
    order: obj.order,
    type,
    status: typeof obj.status === "string" ? obj.status : "blank",
    selectedIndices,
    tfMarks,
    maxPoints: typeof obj.maxPoints === "number" ? obj.maxPoints : undefined,
    earnedPoints: typeof obj.earnedPoints === "number" ? obj.earnedPoints : undefined,
    isCorrect: typeof obj.isCorrect === "boolean" ? obj.isCorrect : undefined,
    needsReview: typeof obj.needsReview === "boolean" ? obj.needsReview : undefined,
    fillRatios,
    manualOverride: Boolean(obj.manualOverride),
  };
}

/**
 * Recomputes detectedAnswers and submission scores from an authoritative answer key.
 */
export function recomputeSubmissionFromAnswerKey(params: {
  answerKey: AnswerKeyQuestion[];
  tfScoringMode: TFScoringMode;
  detectedAnswers: unknown[];
  discursiveScore: number;
}): {
  detectedAnswers: DetectedAnswerRecord[];
  objectiveScore: number;
  discursiveScore: number;
  finalScore: number;
  maxScore: number;
  needsReview: boolean;
} {
  const existingByOrder = new Map<number, DetectedAnswerRecord>();
  for (const raw of params.detectedAnswers) {
    const parsed = parseExistingDetected(raw);
    if (parsed) {
      existingByOrder.set(parsed.order, parsed);
    }
  }

  let objectiveCents = 0;
  let annulledOpenCents = 0;
  let maxNonAnnulledOpenCents = 0;
  let maxCents = 0;
  let anyReview = false;
  const nextDetected: DetectedAnswerRecord[] = [];

  for (const ak of params.answerKey) {
    const existing = existingByOrder.get(ak.order);
    const qMaxCents = Math.max(0, roundCents(ak.points));
    maxCents += qMaxCents;
    const maxPoints = fromCents(qMaxCents);
    const manualOverride = Boolean(existing?.manualOverride);

    if (ak.annulled === true) {
      if (ak.type === "open") {
        annulledOpenCents += qMaxCents;
      } else {
        objectiveCents += qMaxCents;
      }
      nextDetected.push({
        order: ak.order,
        type: ak.type,
        status: existing?.status ?? "annulled",
        selectedIndices: existing?.selectedIndices ?? [],
        tfMarks: existing?.tfMarks ?? [],
        maxPoints,
        earnedPoints: maxPoints,
        isCorrect: true,
        needsReview: false,
        ...(existing?.fillRatios ? { fillRatios: existing.fillRatios } : {}),
        ...(manualOverride ? { manualOverride: true } : {}),
      });
      continue;
    }

    if (ak.type === "mc") {
      const selected = existing?.selectedIndices ?? [];
      const computedStatus =
        existing?.status === "low_confidence" && !manualOverride
          ? "low_confidence"
          : selected.length === 1
            ? "marked_single"
            : selected.length > 1
              ? "multiple_marked"
              : "blank";
      const isCorrect =
        computedStatus === "marked_single" &&
        selected.length === 1 &&
        ak.correctIndex !== null &&
        ak.correctIndex !== undefined &&
        selected[0] === ak.correctIndex;
      const earnedCents = isCorrect ? qMaxCents : 0;
      objectiveCents += earnedCents;

      const needsReview =
        !manualOverride && (selected.length !== 1 || existing?.status === "low_confidence");
      if (needsReview) anyReview = true;

      nextDetected.push({
        order: ak.order,
        type: "mc",
        status: computedStatus,
        selectedIndices: selected,
        tfMarks: existing?.tfMarks ?? [],
        maxPoints,
        earnedPoints: fromCents(earnedCents),
        isCorrect,
        needsReview,
        ...(existing?.fillRatios ? { fillRatios: existing.fillRatios } : {}),
        ...(manualOverride ? { manualOverride: true } : {}),
      });
    } else if (ak.type === "tf") {
      const expected = ak.tfKey ?? [];
      const totalItems = expected.length;
      const marks = Array.from(
        { length: totalItems },
        (_, idx) => existing?.tfMarks?.[idx] ?? "blank",
      );

      let hits = 0;
      let hasBlankOrMultiple = false;
      for (let idx = 0; idx < totalItems; idx++) {
        const mark = marks[idx];
        if (mark === "blank" || mark === "multiple_marked") {
          hasBlankOrMultiple = true;
        }
        if ((mark === "T" && expected[idx] === true) || (mark === "F" && expected[idx] === false)) {
          hits++;
        }
      }

      const mode = ak.tfScoringOverride ?? params.tfScoringMode;
      const earnedCents =
        totalItems === 0
          ? 0
          : mode === "all_or_nothing"
            ? hits === totalItems
              ? qMaxCents
              : 0
            : Math.round((qMaxCents * hits) / totalItems);
      objectiveCents += earnedCents;

      const needsReview = !manualOverride && hasBlankOrMultiple;
      if (needsReview) anyReview = true;

      const status = marks.some((m) => m === "multiple_marked")
        ? "multiple_marked"
        : marks.every((m) => m === "blank")
          ? "blank"
          : "marked_single";

      nextDetected.push({
        order: ak.order,
        type: "tf",
        status,
        selectedIndices: existing?.selectedIndices ?? [],
        tfMarks: marks,
        maxPoints,
        earnedPoints: fromCents(earnedCents),
        isCorrect: totalItems > 0 && hits === totalItems,
        needsReview,
        ...(existing?.fillRatios ? { fillRatios: existing.fillRatios } : {}),
        ...(manualOverride ? { manualOverride: true } : {}),
      });
    } else {
      maxNonAnnulledOpenCents += qMaxCents;
      const needsReview = !manualOverride && params.discursiveScore <= 0;
      if (needsReview) anyReview = true;

      nextDetected.push({
        order: ak.order,
        type: "open",
        status: existing?.status ?? "open",
        selectedIndices: [],
        tfMarks: [],
        maxPoints,
        earnedPoints: 0,
        isCorrect: false,
        needsReview,
        ...(existing?.fillRatios ? { fillRatios: existing.fillRatios } : {}),
        ...(manualOverride ? { manualOverride: true } : {}),
      });
    }
  }

  const maxScore = fromCents(maxCents);
  const objectiveScore = fromCents(objectiveCents);
  const maxDiscursiveCents = Math.max(0, maxCents - objectiveCents);
  let clampedDiscursiveCents = 0;
  if (annulledOpenCents > 0) {
    const manualDiscursiveCents = Math.max(
      0,
      Math.min(roundCents(params.discursiveScore), maxNonAnnulledOpenCents),
    );
    clampedDiscursiveCents = Math.min(
      maxDiscursiveCents,
      manualDiscursiveCents + annulledOpenCents,
    );
  } else {
    clampedDiscursiveCents = Math.max(
      0,
      Math.min(roundCents(params.discursiveScore), maxDiscursiveCents),
    );
  }
  const discursiveScore = fromCents(clampedDiscursiveCents);
  const finalScore = fromCents(objectiveCents + clampedDiscursiveCents);

  return {
    detectedAnswers: nextDetected,
    objectiveScore,
    discursiveScore,
    finalScore,
    maxScore,
    needsReview: anyReview,
  };
}

/**
 * Applies manual bubble/mark overrides from the teacher and recalculates submission scores.
 */
export function applySubmissionQuestionOverrides(params: {
  answerKey: AnswerKeyQuestion[];
  tfScoringMode: TFScoringMode;
  existingDetectedAnswers: unknown[];
  overrides: QuestionOverrideInput[];
  discursiveScore: number;
}): {
  detectedAnswers: DetectedAnswerRecord[];
  objectiveScore: number;
  discursiveScore: number;
  finalScore: number;
  maxScore: number;
  needsReview: boolean;
} {
  const byOrder = new Map<number, DetectedAnswerRecord>();
  for (const raw of params.existingDetectedAnswers) {
    const parsed = parseExistingDetected(raw);
    if (parsed) {
      byOrder.set(parsed.order, parsed);
    }
  }

  const keyByOrder = new Map(params.answerKey.map((ak) => [ak.order, ak]));

  for (const ov of params.overrides) {
    const ak = keyByOrder.get(ov.order);
    if (!ak) continue;
    const prev = byOrder.get(ov.order);

    if (ak.type === "mc") {
      const nextSel = Array.isArray(ov.selectedIndices)
        ? [...new Set(ov.selectedIndices.filter((n) => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b)
        : (prev?.selectedIndices ?? []);
      const status =
        nextSel.length === 0
          ? "blank"
          : nextSel.length === 1
            ? "marked_single"
            : "multiple_marked";
      byOrder.set(ov.order, {
        order: ov.order,
        type: "mc",
        status,
        selectedIndices: nextSel,
        tfMarks: [],
        fillRatios: prev?.fillRatios,
        manualOverride: true,
      });
    } else if (ak.type === "tf") {
      const len = ak.tfKey?.length ?? ov.tfMarks?.length ?? prev?.tfMarks?.length ?? 0;
      const nextMarks = Array.from({ length: len }, (_, idx) => {
        const m = ov.tfMarks?.[idx] ?? prev?.tfMarks?.[idx] ?? "blank";
        return m === "T" || m === "F" ? m : ("blank" as const);
      });
      byOrder.set(ov.order, {
        order: ov.order,
        type: "tf",
        status: nextMarks.every((m) => m === "blank") ? "blank" : "marked_single",
        selectedIndices: [],
        tfMarks: nextMarks,
        fillRatios: prev?.fillRatios,
        manualOverride: true,
      });
    }
  }

  return recomputeSubmissionFromAnswerKey({
    answerKey: params.answerKey,
    tfScoringMode: params.tfScoringMode,
    detectedAnswers: Array.from(byOrder.values()),
    discursiveScore: params.discursiveScore,
  });
}

/**
 * Updates a variation's answer key when a question is annulled or its official answer changes.
 */
export function applyRegradeToVariationKey(params: {
  answerKey: AnswerKeyQuestion[];
  questionOrder: Array<{ order: number; questionId: string; optionOrder?: number[] }>;
  targetQuestionId: string;
  action: "annul" | "change_key";
  canonicalCorrectIndex?: number;
  canonicalTfKey?: boolean[];
}): AnswerKeyQuestion[] {
  const orderMap = new Map(params.questionOrder.map((entry) => [entry.questionId, entry]));

  return params.answerKey.map((ak) => {
    if (ak.questionId !== params.targetQuestionId) return ak;

    if (params.action === "annul") {
      return {
        ...ak,
        annulled: true,
      };
    }

    const qOrder = orderMap.get(ak.questionId);
    const optionOrder = qOrder?.optionOrder;

    if (ak.type === "mc" && params.canonicalCorrectIndex !== undefined) {
      const mappedIndex =
        Array.isArray(optionOrder) && optionOrder.length > 0
          ? optionOrder.indexOf(params.canonicalCorrectIndex)
          : params.canonicalCorrectIndex;
      return {
        ...ak,
        annulled: false,
        correctIndex: mappedIndex >= 0 ? mappedIndex : params.canonicalCorrectIndex,
      };
    }

    if (ak.type === "tf" && params.canonicalTfKey) {
      const mappedTf =
        Array.isArray(optionOrder) && optionOrder.length > 0
          ? optionOrder.map((origIdx) => params.canonicalTfKey![origIdx] ?? false)
          : [...params.canonicalTfKey];
      return {
        ...ak,
        annulled: false,
        tfKey: mappedTf,
      };
    }

    return {
      ...ak,
      annulled: false,
    };
  });
}

/**
 * Extracts multiple-choice answer indices (0..7 for A..H) from pasted text like
 * "ABCDE" or "Gabarito: 1-A, 2.B, 3)C, Q4:D" without leaking prose letters.
 */
export function parseQuickAnswerKey(raw: string, maxQuestions = 60): number[] {
  const rawTokens = raw.trim().split(/[\s,;/|]+/);
  const result: number[] = [];

  for (const rawToken of rawTokens) {
    if (!rawToken) continue;
    // Ignore lowercase PT-BR prepositions ("de", "da") so prose like "Prova de Matemática" yields []
    if (rawToken === "de" || rawToken === "da") continue;

    const token = rawToken.toUpperCase();
    const stripped = token
      .replace(/^(?:Q\.?\s*)?\d+\s*[.):-]?\s*/, "")
      .replace(/[:.\-)]+$/, "");
    if (!stripped || !/^[A-H]+$/.test(stripped)) continue;
    for (const ch of stripped) {
      result.push(ch.charCodeAt(0) - 65);
      if (result.length >= maxQuestions) return result;
    }
  }

  return result;
}
