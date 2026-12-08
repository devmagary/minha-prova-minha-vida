import { z } from "zod";

export const RELEASE_LEVELS = [
  "private",
  "score_only",
  "score_and_key",
  "public_key",
] as const;

export type ReleaseLevel = (typeof RELEASE_LEVELS)[number];

export const ReleasePolicySchema = z.object({
  releaseLevel: z.enum(RELEASE_LEVELS).default("private"),
  releaseAt: z.string().datetime().nullable().default(null),
});

export type ReleasePolicy = z.infer<typeof ReleasePolicySchema>;

export interface ReleaseAccessCheck {
  released: boolean;
  requiresStudentCredential: boolean;
  reason?: "private" | "scheduled_future";
}

export function checkReleaseAccess(
  policy: ReleasePolicy,
  now: Date = new Date(),
): ReleaseAccessCheck {
  if (policy.releaseLevel === "private") {
    return {
      released: false,
      requiresStudentCredential: false,
      reason: "private",
    };
  }

  if (policy.releaseAt) {
    const releaseTime = new Date(policy.releaseAt).getTime();
    if (!Number.isNaN(releaseTime) && releaseTime > now.getTime()) {
      return {
        released: false,
        requiresStudentCredential: false,
        reason: "scheduled_future",
      };
    }
  }

  return {
    released: true,
    requiresStudentCredential: policy.releaseLevel !== "public_key",
  };
}

export interface FullSubmissionView {
  variationCode: string;
  examTitle: string;
  studentName?: string | null;
  enrollmentCode?: string | null;
  finalScore: number;
  maxScore: number;
  objectiveScore: number;
  discursiveScore: number;
  answerKey: Array<{
    order: number;
    type: "mc" | "tf" | "open";
    points: number;
    correctAnswer: unknown;
    studentAnswer?: unknown;
    earnedPoints?: number;
    isCorrect?: boolean;
    annulled?: boolean;
  }>;
  scanImageUrl?: string | null;
}

export type ControlledStudentResult =
  | { status: "blocked"; reason: "private" | "scheduled_future"; releaseAt?: string | null }
  | { status: "requires_credential"; releaseLevel: "score_only" | "score_and_key" }
  | { status: "invalid_credential" }
  | {
      status: "ok";
      releaseLevel: "score_only";
      examTitle: string;
      variationCode: string;
      studentName: string | null;
      finalScore: number;
      maxScore: number;
    }
  | {
      status: "ok";
      releaseLevel: "score_and_key";
      examTitle: string;
      variationCode: string;
      studentName: string | null;
      finalScore: number;
      maxScore: number;
      objectiveScore: number;
      discursiveScore: number;
      answerKey: FullSubmissionView["answerKey"];
      scanImageUrl: string | null;
    }
  | {
      status: "ok";
      releaseLevel: "public_key";
      examTitle: string;
      variationCode: string;
      answerKey: Array<{
        order: number;
        type: "mc" | "tf" | "open";
        points: number;
        correctAnswer: unknown;
        annulled?: boolean;
      }>;
    };

export function projectStudentResult(
  policy: ReleasePolicy,
  data: FullSubmissionView,
  credentialMatched: boolean,
  now: Date = new Date(),
): ControlledStudentResult {
  const check = checkReleaseAccess(policy, now);
  if (!check.released) {
    return {
      status: "blocked",
      reason: check.reason ?? "private",
      releaseAt: policy.releaseAt,
    };
  }

  if (policy.releaseLevel === "public_key") {
    return {
      status: "ok",
      releaseLevel: "public_key",
      examTitle: data.examTitle,
      variationCode: data.variationCode,
      answerKey: data.answerKey.map((item) => ({
        order: item.order,
        type: item.type,
        points: item.points,
        correctAnswer: item.correctAnswer,
        annulled: item.annulled,
      })),
    };
  }

  if (!credentialMatched) {
    return { status: "invalid_credential" };
  }

  if (policy.releaseLevel === "score_only") {
    return {
      status: "ok",
      releaseLevel: "score_only",
      examTitle: data.examTitle,
      variationCode: data.variationCode,
      studentName: data.studentName ?? null,
      finalScore: data.finalScore,
      maxScore: data.maxScore,
    };
  }

  return {
    status: "ok",
    releaseLevel: "score_and_key",
    examTitle: data.examTitle,
    variationCode: data.variationCode,
    studentName: data.studentName ?? null,
    finalScore: data.finalScore,
    maxScore: data.maxScore,
    objectiveScore: data.objectiveScore,
    discursiveScore: data.discursiveScore,
    answerKey: data.answerKey,
    scanImageUrl: data.scanImageUrl ?? null,
  };
}
