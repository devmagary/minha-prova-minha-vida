import type { TFScoringMode } from "../schemas/question";

export type MarkStatus = "marked_single" | "blank" | "multiple_marked" | "low_confidence";

export interface AnswerKeyQuestion {
  order: number;
  questionId: string;
  type: "mc" | "tf" | "open";
  points: number;
  correctIndex?: number | null;
  tfKey?: boolean[];
  tfScoringOverride?: TFScoringMode;
  annulled?: boolean;
}

export type QuestionResponseInput =
  | {
      order: number;
      type: "mc";
      selectedIndices: number[];
      status?: MarkStatus;
    }
  | {
      order: number;
      type: "tf";
      items: Array<"T" | "F" | "blank" | "multiple_marked">;
    }
  | {
      order: number;
      type: "open";
      manualScore: number;
    };

export interface GradedQuestionResult {
  order: number;
  questionId: string;
  type: "mc" | "tf" | "open";
  maxPoints: number;
  earnedPoints: number;
  isCorrect: boolean;
  needsReview: boolean;
  reason?: string;
}

export interface GradeSubmissionResult {
  objectiveScore: number;
  discursiveScore: number;
  finalScore: number;
  maxScore: number;
  needsReview: boolean;
  questionBreakdown: GradedQuestionResult[];
}

function roundCents(value: number): number {
  return Math.round(value * 100);
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function gradeSubmission(params: {
  answerKey: AnswerKeyQuestion[];
  responses: QuestionResponseInput[];
  tfScoringMode: TFScoringMode;
}): GradeSubmissionResult {
  const responseByOrder = new Map<number, QuestionResponseInput>();
  for (const r of params.responses) {
    responseByOrder.set(r.order, r);
  }

  let objectiveCents = 0;
  let discursiveCents = 0;
  let maxCents = 0;
  let anyReview = false;
  const breakdown: GradedQuestionResult[] = [];

  for (const q of params.answerKey) {
    const qMaxCents = Math.max(0, roundCents(q.points));
    maxCents += qMaxCents;
    const resp = responseByOrder.get(q.order);

    if (q.annulled === true) {
      if (q.type === "open") {
        discursiveCents += qMaxCents;
      } else {
        objectiveCents += qMaxCents;
      }
      breakdown.push({
        order: q.order,
        questionId: q.questionId,
        type: q.type,
        maxPoints: fromCents(qMaxCents),
        earnedPoints: fromCents(qMaxCents),
        isCorrect: true,
        needsReview: false,
        reason: "annulled",
      });
      continue;
    }

    if (q.type === "mc") {
      if (!resp || resp.type !== "mc") {
        breakdown.push({
          order: q.order,
          questionId: q.questionId,
          type: "mc",
          maxPoints: fromCents(qMaxCents),
          earnedPoints: 0,
          isCorrect: false,
          needsReview: false,
          reason: "blank",
        });
        continue;
      }

      const status = resp.status ?? (resp.selectedIndices.length === 1 ? "marked_single" : resp.selectedIndices.length > 1 ? "multiple_marked" : "blank");
      const reviewFlag = status === "multiple_marked" || status === "low_confidence";
      if (reviewFlag) anyReview = true;

      const isCorrect =
        status === "marked_single" &&
        resp.selectedIndices.length === 1 &&
        q.correctIndex !== null &&
        q.correctIndex !== undefined &&
        resp.selectedIndices[0] === q.correctIndex;

      const earnedCents = isCorrect ? qMaxCents : 0;
      objectiveCents += earnedCents;

      breakdown.push({
        order: q.order,
        questionId: q.questionId,
        type: "mc",
        maxPoints: fromCents(qMaxCents),
        earnedPoints: fromCents(earnedCents),
        isCorrect,
        needsReview: reviewFlag,
        reason: status,
      });
    } else if (q.type === "tf") {
      const expected = q.tfKey ?? [];
      const totalItems = expected.length;
      if (totalItems === 0 || !resp || resp.type !== "tf") {
        breakdown.push({
          order: q.order,
          questionId: q.questionId,
          type: "tf",
          maxPoints: fromCents(qMaxCents),
          earnedPoints: 0,
          isCorrect: false,
          needsReview: false,
          reason: "blank",
        });
        continue;
      }

      let hits = 0;
      let reviewFlag = false;
      for (let idx = 0; idx < totalItems; idx++) {
        const mark = resp.items[idx] ?? "blank";
        if (mark === "multiple_marked") reviewFlag = true;
        const expectedBool = expected[idx];
        if ((mark === "T" && expectedBool === true) || (mark === "F" && expectedBool === false)) {
          hits++;
        }
      }
      if (reviewFlag) anyReview = true;

      const mode = q.tfScoringOverride ?? params.tfScoringMode;
      let earnedCents = 0;
      if (mode === "all_or_nothing") {
        earnedCents = hits === totalItems ? qMaxCents : 0;
      } else {
        earnedCents = Math.round((qMaxCents * hits) / totalItems);
      }

      objectiveCents += earnedCents;
      breakdown.push({
        order: q.order,
        questionId: q.questionId,
        type: "tf",
        maxPoints: fromCents(qMaxCents),
        earnedPoints: fromCents(earnedCents),
        isCorrect: hits === totalItems,
        needsReview: reviewFlag,
        reason: `${hits}/${totalItems}`,
      });
    } else {
      const rawManual = resp && resp.type === "open" ? resp.manualScore : 0;
      const clampedCents = Math.min(qMaxCents, Math.max(0, roundCents(rawManual)));
      discursiveCents += clampedCents;

      breakdown.push({
        order: q.order,
        questionId: q.questionId,
        type: "open",
        maxPoints: fromCents(qMaxCents),
        earnedPoints: fromCents(clampedCents),
        isCorrect: clampedCents === qMaxCents && qMaxCents > 0,
        needsReview: false,
      });
    }
  }

  return {
    objectiveScore: fromCents(objectiveCents),
    discursiveScore: fromCents(discursiveCents),
    finalScore: fromCents(objectiveCents + discursiveCents),
    maxScore: fromCents(maxCents),
    needsReview: anyReview,
    questionBreakdown: breakdown,
  };
}
