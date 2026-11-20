import type { QuestionOption } from "../schemas/question";
import type { AnswerKeyQuestion } from "../grading/evaluator";

export const RANDOMIZATION_MODES = [
  "none",
  "items_only",
  "questions_and_items",
  "full",
] as const;

export type RandomizationMode = (typeof RANDOMIZATION_MODES)[number];

export interface ExamQuestionForShuffle {
  questionId: string;
  type: "mc" | "tf" | "open";
  points: number;
  options: QuestionOption[];
}

export interface ShuffledQuestionInstance {
  order: number;
  questionId: string;
  type: "mc" | "tf" | "open";
  points: number;
  optionOrder: number[];
  shuffledOptions: QuestionOption[];
}

export interface GeneratedExamVariation {
  variationIndex: number;
  variationCode: string;
  studentId: string | null;
  questions: ShuffledQuestionInstance[];
  answerKey: AnswerKeyQuestion[];
}

function fnv1aHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleIndices(length: number, rand: () => number): number[] {
  const arr = Array.from({ length }, (_, idx) => idx);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    const swap = arr[j];
    if (tmp !== undefined && swap !== undefined) {
      arr[i] = swap;
      arr[j] = tmp;
    }
  }
  return arr;
}

export function generateExamVariation(params: {
  jobCode: string;
  variationIndex: number;
  questions: ExamQuestionForShuffle[];
  randomizationMode: RandomizationMode;
  studentId?: string | null;
}): GeneratedExamVariation {
  const seed = fnv1aHash(`${params.jobCode}:${params.variationIndex}:${params.randomizationMode}`);
  const rand = createMulberry32(seed);

  const shouldShuffleQuestions =
    params.randomizationMode === "questions_and_items" ||
    params.randomizationMode === "full";

  const shouldShuffleMcItems = params.randomizationMode !== "none";
  const shouldShuffleTfItems =
    params.randomizationMode === "items_only" || params.randomizationMode === "full";

  const questionIndices = shouldShuffleQuestions
    ? shuffleIndices(params.questions.length, rand)
    : Array.from({ length: params.questions.length }, (_, idx) => idx);

  const instances: ShuffledQuestionInstance[] = [];
  const answerKey: AnswerKeyQuestion[] = [];

  questionIndices.forEach((origQIdx, pos) => {
    const q = params.questions[origQIdx];
    if (!q) return;

    const order = pos + 1;
    let optionOrder = Array.from({ length: q.options.length }, (_, idx) => idx);

    if (q.type === "mc" && shouldShuffleMcItems && q.options.length > 1) {
      optionOrder = shuffleIndices(q.options.length, rand);
    } else if (q.type === "tf" && shouldShuffleTfItems && q.options.length > 1) {
      optionOrder = shuffleIndices(q.options.length, rand);
    }

    const shuffledOptions: QuestionOption[] = [];
    for (const origOptIdx of optionOrder) {
      const opt = q.options[origOptIdx];
      if (opt) shuffledOptions.push(opt);
    }

    instances.push({
      order,
      questionId: q.questionId,
      type: q.type,
      points: q.points,
      optionOrder,
      shuffledOptions,
    });

    if (q.type === "mc") {
      const correctPos = shuffledOptions.findIndex((o) => o.isCorrect);
      answerKey.push({
        order,
        questionId: q.questionId,
        type: "mc",
        points: q.points,
        correctIndex: correctPos >= 0 ? correctPos : 0,
      });
    } else if (q.type === "tf") {
      answerKey.push({
        order,
        questionId: q.questionId,
        type: "tf",
        points: q.points,
        tfKey: shuffledOptions.map((o) => o.isCorrect),
      });
    } else {
      answerKey.push({
        order,
        questionId: q.questionId,
        type: "open",
        points: q.points,
      });
    }
  });

  return {
    variationIndex: params.variationIndex,
    variationCode: `${params.jobCode}.${params.variationIndex}`,
    studentId: params.studentId ?? null,
    questions: instances,
    answerKey,
  };
}
