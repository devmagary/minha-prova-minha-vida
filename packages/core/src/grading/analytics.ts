import type { AnswerKeyQuestion } from "./evaluator";

export interface AnalyticsOptionMeta {
  index: number;
  label: string;
  textSnippet: string;
  isCorrect: boolean;
}

export interface AnalyticsQuestionMeta {
  questionId: string;
  canonicalOrder: number;
  shortCode?: string;
  stemSnippet: string;
  type: "mc" | "tf" | "open";
  points: number;
  options: AnalyticsOptionMeta[];
}

export interface VariationQuestionOrderEntry {
  order: number;
  questionId: string;
  optionOrder?: number[];
}

export interface AnalyticsVariationInput {
  id: string;
  variationCode: string;
  questionOrder: VariationQuestionOrderEntry[];
  answerKey: AnswerKeyQuestion[];
}

export interface DetectedAnswerInput {
  order: number;
  type: "mc" | "tf" | "open";
  status: string;
  selectedIndices?: number[];
  tfMarks?: string[];
  maxPoints?: number;
  earnedPoints?: number;
  isCorrect?: boolean;
}

export interface AnalyticsSubmissionInput {
  id: string;
  variationId: string;
  variationCode: string;
  studentId: string | null;
  studentName?: string | null;
  objectiveScore: number;
  discursiveScore: number;
  finalScore: number;
  maxScore: number;
  status: "pending_review" | "confirmed";
  detectedAnswers: DetectedAnswerInput[];
}

export interface OptionDistributionStat {
  originalIndex: number;
  label: string;
  textSnippet: string;
  isCorrect: boolean;
  count: number;
  ratePct: number;
  isTopDistractor: boolean;
}

export interface TfSubItemStat {
  originalIndex: number;
  label: string;
  textSnippet: string;
  expectedTrue: boolean | null;
  trueCount: number;
  falseCount: number;
  blankCount: number;
  multipleCount: number;
  correctCount: number;
  correctRatePct: number;
}

export interface QuestionPedagogicalStat {
  questionId: string;
  canonicalOrder: number;
  shortCode: string;
  stemSnippet: string;
  type: "mc" | "tf" | "open";
  points: number;
  attemptsCount: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  multipleMarkedCount: number;
  correctRatePct: number;
  avgEarnedPoints: number;
  topDistractor: {
    originalIndex: number;
    label: string;
    textSnippet: string;
    count: number;
    ratePct: number;
  } | null;
  optionsDistribution: OptionDistributionStat[];
  tfSubItems: TfSubItemStat[];
}

export interface ScoreBandBucket {
  label: string;
  minPct: number;
  maxPct: number;
  count: number;
  ratePct: number;
}

export interface JobPedagogicalSummary {
  totalSubmissions: number;
  confirmedCount: number;
  pendingReviewCount: number;
  maxScore: number;
  meanScore: number;
  medianScore: number;
  stdDevScore: number;
  minScore: number;
  maxObservedScore: number;
  passRatePct: number;
}

export interface JobPedagogicalAnalytics {
  summary: JobPedagogicalSummary;
  scoreBands: ScoreBandBucket[];
  questions: QuestionPedagogicalStat[];
  hardestQuestions: Array<{
    questionId: string;
    canonicalOrder: number;
    shortCode: string;
    stemSnippet: string;
    correctRatePct: number;
    blankCount: number;
    multipleMarkedCount: number;
    topDistractorLabel: string | null;
    topDistractorRatePct: number | null;
  }>;
}

export interface ClassJobAnalyticsInput {
  jobId: string;
  publicJobCode: string;
  className: string;
  analytics: JobPedagogicalAnalytics;
}

export interface CrossClassRow {
  jobId: string;
  publicJobCode: string;
  className: string;
  summary: JobPedagogicalSummary;
}

export interface CrossClassQuestionComparison {
  questionId: string;
  canonicalOrder: number;
  shortCode: string;
  stemSnippet: string;
  type: "mc" | "tf" | "open";
  overallCorrectRatePct: number;
  byClass: Array<{
    jobId: string;
    publicJobCode: string;
    className: string;
    attemptsCount: number;
    correctRatePct: number;
    topDistractorLabel: string | null;
  }>;
}

export interface CrossClassExamAnalytics {
  overallSummary: JobPedagogicalSummary;
  classes: CrossClassRow[];
  questionsComparison: CrossClassQuestionComparison[];
}

const LETTERS = ["a", "b", "c", "d", "e", "f", "g", "h"];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pct(num: number, den: number): number {
  if (den <= 0) return 0;
  return round2((num / den) * 100);
}

function computeSummaryStats(scores: Array<{ finalScore: number; maxScore: number; status: string }>): JobPedagogicalSummary {
  const totalSubmissions = scores.length;
  if (totalSubmissions === 0) {
    return {
      totalSubmissions: 0,
      confirmedCount: 0,
      pendingReviewCount: 0,
      maxScore: 0,
      meanScore: 0,
      medianScore: 0,
      stdDevScore: 0,
      minScore: 0,
      maxObservedScore: 0,
      passRatePct: 0,
    };
  }

  let confirmedCount = 0;
  let pendingReviewCount = 0;
  let maxScoreRef = 0;
  let passCount = 0;
  const values: number[] = [];

  for (const s of scores) {
    if (s.status === "confirmed") confirmedCount += 1;
    else pendingReviewCount += 1;
    if (s.maxScore > maxScoreRef) maxScoreRef = s.maxScore;
    values.push(s.finalScore);
    if (s.maxScore > 0 && s.finalScore + 1e-9 >= s.maxScore * 0.6) {
      passCount += 1;
    }
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, v) => acc + v, 0);
  const meanScore = round2(sum / totalSubmissions);
  const mid = Math.floor(totalSubmissions / 2);
  const medianRaw =
    totalSubmissions % 2 === 1
      ? (sorted[mid] ?? 0)
      : (((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
  const variance =
    values.reduce((acc, v) => acc + (v - sum / totalSubmissions) ** 2, 0) / totalSubmissions;

  return {
    totalSubmissions,
    confirmedCount,
    pendingReviewCount,
    maxScore: round2(maxScoreRef),
    meanScore,
    medianScore: round2(medianRaw),
    stdDevScore: round2(Math.sqrt(variance)),
    minScore: round2(sorted[0] ?? 0),
    maxObservedScore: round2(sorted[sorted.length - 1] ?? 0),
    passRatePct: pct(passCount, totalSubmissions),
  };
}

function buildScoreBands(scores: Array<{ finalScore: number; maxScore: number }>): ScoreBandBucket[] {
  const defs = [
    { label: "0%–20%", minPct: 0, maxPct: 20 },
    { label: "20%–40%", minPct: 20, maxPct: 40 },
    { label: "40%–60%", minPct: 40, maxPct: 60 },
    { label: "60%–80%", minPct: 60, maxPct: 80 },
    { label: "80%–100%", minPct: 80, maxPct: 100 },
  ];
  const counts = [0, 0, 0, 0, 0];
  const total = scores.length;

  for (const s of scores) {
    const ratioPct = s.maxScore > 0 ? Math.max(0, Math.min(100, (s.finalScore / s.maxScore) * 100)) : 0;
    let bucketIdx = 0;
    if (ratioPct >= 80) bucketIdx = 4;
    else if (ratioPct >= 60) bucketIdx = 3;
    else if (ratioPct >= 40) bucketIdx = 2;
    else if (ratioPct >= 20) bucketIdx = 1;
    else bucketIdx = 0;
    counts[bucketIdx] = (counts[bucketIdx] ?? 0) + 1;
  }

  return defs.map((d, i) => ({
    ...d,
    count: counts[i] ?? 0,
    ratePct: pct(counts[i] ?? 0, total),
  }));
}

interface QuestionAccumulator {
  meta: AnalyticsQuestionMeta;
  attempts: number;
  correct: number;
  wrong: number;
  blank: number;
  multiple: number;
  earnedSum: number;
  optionCounts: Map<number, number>;
  tfSubStats: Map<
    number,
    { trueCount: number; falseCount: number; blankCount: number; multipleCount: number; correctCount: number; expectedTrue: boolean | null }
  >;
}

export function computeJobPedagogicalAnalytics(params: {
  questionsMeta?: AnalyticsQuestionMeta[];
  variations: AnalyticsVariationInput[];
  submissions: AnalyticsSubmissionInput[];
}): JobPedagogicalAnalytics {
  const variationById = new Map<string, AnalyticsVariationInput>();
  for (const v of params.variations) {
    variationById.set(v.id, v);
  }

  const accByQId = new Map<string, QuestionAccumulator>();

  const ensureQuestion = (qId: string, fallbackOrder: number, qType: "mc" | "tf" | "open", points: number) => {
    let existing = accByQId.get(qId);
    if (existing) return existing;
    const meta: AnalyticsQuestionMeta = {
      questionId: qId,
      canonicalOrder: fallbackOrder,
      shortCode: `Q.${fallbackOrder}`,
      stemSnippet: `Questão ${fallbackOrder}`,
      type: qType,
      points,
      options: [],
    };
    existing = {
      meta,
      attempts: 0,
      correct: 0,
      wrong: 0,
      blank: 0,
      multiple: 0,
      earnedSum: 0,
      optionCounts: new Map(),
      tfSubStats: new Map(),
    };
    accByQId.set(qId, existing);
    return existing;
  };

  if (params.questionsMeta) {
    for (const m of params.questionsMeta) {
      accByQId.set(m.questionId, {
        meta: { ...m, options: m.options.map((o) => ({ ...o })) },
        attempts: 0,
        correct: 0,
        wrong: 0,
        blank: 0,
        multiple: 0,
        earnedSum: 0,
        optionCounts: new Map(),
        tfSubStats: new Map(),
      });
    }
  } else if (params.variations[0]) {
    // Fallback para "So Gabarito" sem examId vinculado
    const firstVar = params.variations[0];
    const keyByOrder = new Map(firstVar.answerKey.map((k) => [k.order, k]));
    firstVar.questionOrder.forEach((entry, idx) => {
      const ak = keyByOrder.get(entry.order);
      const qType = ak?.type ?? "mc";
      const pts = ak?.points ?? 1;
      const optCount =
        qType === "tf"
          ? ak?.tfKey?.length ?? entry.optionOrder?.length ?? 2
          : entry.optionOrder?.length ?? 5;
      const options: AnalyticsOptionMeta[] = Array.from({ length: optCount }, (_, i) => ({
        index: i,
        label: LETTERS[i] ?? String(i + 1),
        textSnippet: qType === "tf" ? `Item ${LETTERS[i] ?? i + 1}` : `Alternativa ${(LETTERS[i] ?? String(i + 1)).toUpperCase()}`,
        isCorrect: qType === "tf" ? Boolean(ak?.tfKey?.[i]) : ak?.correctIndex === i,
      }));
      accByQId.set(entry.questionId, {
        meta: {
          questionId: entry.questionId,
          canonicalOrder: idx + 1,
          shortCode: `Q.${idx + 1}`,
          stemSnippet: `Questão ${idx + 1}`,
          type: qType,
          points: pts,
          options,
        },
        attempts: 0,
        correct: 0,
        wrong: 0,
        blank: 0,
        multiple: 0,
        earnedSum: 0,
        optionCounts: new Map(),
        tfSubStats: new Map(),
      });
    });
  }

  for (const sub of params.submissions) {
    const variation = variationById.get(sub.variationId);
    const orderByDisplay = new Map<number, VariationQuestionOrderEntry>();
    const keyByDisplay = new Map<number, AnswerKeyQuestion>();
    if (variation) {
      for (const entry of variation.questionOrder || []) {
        orderByDisplay.set(entry.order, entry);
      }
      for (const ak of variation.answerKey || []) {
        keyByDisplay.set(ak.order, ak);
      }
    }

    for (const ans of sub.detectedAnswers || []) {
      const orderEntry = orderByDisplay.get(ans.order);
      const keyEntry = keyByDisplay.get(ans.order);
      const qId = orderEntry?.questionId ?? keyEntry?.questionId ?? `q-${ans.order}`;
      const acc = ensureQuestion(qId, ans.order, ans.type, ans.maxPoints ?? keyEntry?.points ?? 1);

      acc.attempts += 1;
      const earned = typeof ans.earnedPoints === "number" ? ans.earnedPoints : 0;
      acc.earnedSum += earned;

      if (ans.type === "mc") {
        const status = ans.status;
        if (status === "blank") {
          acc.blank += 1;
          acc.wrong += 1;
        } else if (status === "multiple_marked" || status === "low_confidence") {
          acc.multiple += 1;
          acc.wrong += 1;
        } else {
          const displayedIdx = ans.selectedIndices?.[0];
          if (typeof displayedIdx === "number") {
            const origIdx = orderEntry?.optionOrder?.[displayedIdx] ?? displayedIdx;
            acc.optionCounts.set(origIdx, (acc.optionCounts.get(origIdx) ?? 0) + 1);
            // Determine correctness robustly from canonical option or answerKey/ans
            const canonicalOpt = acc.meta.options.find((o) => o.index === origIdx);
            const isCorrect =
              canonicalOpt !== undefined
                ? canonicalOpt.isCorrect
                : keyEntry?.correctIndex !== undefined && keyEntry?.correctIndex !== null
                  ? displayedIdx === keyEntry.correctIndex
                  : Boolean(ans.isCorrect);
            if (isCorrect) {
              acc.correct += 1;
            } else {
              acc.wrong += 1;
            }
          } else {
            acc.blank += 1;
            acc.wrong += 1;
          }
        }
      } else if (ans.type === "tf") {
        const marks = ans.tfMarks ?? [];
        const tfKey = keyEntry?.tfKey ?? [];
        if (marks.length === 0 || marks.every((m) => m === "blank")) {
          acc.blank += 1;
        }
        if (marks.some((m) => m === "multiple_marked")) {
          acc.multiple += 1;
        }
        if (ans.isCorrect) {
          acc.correct += 1;
        } else {
          acc.wrong += 1;
        }

        marks.forEach((mark, dispSubIdx) => {
          const origSubIdx = orderEntry?.optionOrder?.[dispSubIdx] ?? dispSubIdx;
          const expectedDisplay = tfKey[dispSubIdx];
          const canonicalOpt = acc.meta.options.find((o) => o.index === origSubIdx);
          const expectedTrue =
            typeof expectedDisplay === "boolean"
              ? expectedDisplay
              : canonicalOpt
                ? canonicalOpt.isCorrect
                : null;

          const subAcc = acc.tfSubStats.get(origSubIdx) ?? {
            trueCount: 0,
            falseCount: 0,
            blankCount: 0,
            multipleCount: 0,
            correctCount: 0,
            expectedTrue,
          };
          if (subAcc.expectedTrue === null && expectedTrue !== null) {
            subAcc.expectedTrue = expectedTrue;
          }
          if (mark === "T") {
            subAcc.trueCount += 1;
            if (subAcc.expectedTrue === true) subAcc.correctCount += 1;
          } else if (mark === "F") {
            subAcc.falseCount += 1;
            if (subAcc.expectedTrue === false) subAcc.correctCount += 1;
          } else if (mark === "multiple_marked") {
            subAcc.multipleCount += 1;
          } else {
            subAcc.blankCount += 1;
          }
          acc.tfSubStats.set(origSubIdx, subAcc);
        });
      } else {
        // Open question
        if (ans.isCorrect || (acc.meta.points > 0 && earned >= acc.meta.points * 0.6)) {
          acc.correct += 1;
        } else if (earned <= 0) {
          acc.wrong += 1;
        }
      }
    }
  }

  const sortedAccs = Array.from(accByQId.values()).sort(
    (a, b) => a.meta.canonicalOrder - b.meta.canonicalOrder,
  );

  const questions: QuestionPedagogicalStat[] = sortedAccs.map((acc) => {
    const m = acc.meta;
    let optionsDistribution: OptionDistributionStat[] = [];
    let topDistractor: QuestionPedagogicalStat["topDistractor"] = null;

    if (m.type === "mc") {
      const maxIndices = Math.max(
        m.options.length,
        ...Array.from(acc.optionCounts.keys()).map((k) => k + 1),
      );
      const rawOpts = Array.from({ length: maxIndices }, (_, origIdx) => {
        const optMeta = m.options.find((o) => o.index === origIdx);
        const count = acc.optionCounts.get(origIdx) ?? 0;
        return {
          originalIndex: origIdx,
          label: optMeta?.label ?? LETTERS[origIdx] ?? String(origIdx + 1),
          textSnippet: optMeta?.textSnippet ?? `Alternativa ${(LETTERS[origIdx] ?? String(origIdx + 1)).toUpperCase()}`,
          isCorrect: optMeta?.isCorrect ?? false,
          count,
          ratePct: pct(count, acc.attempts),
        };
      });

      let bestWrongCount = 0;
      let bestWrongIdx = -1;
      for (const opt of rawOpts) {
        if (!opt.isCorrect && opt.count > bestWrongCount) {
          bestWrongCount = opt.count;
          bestWrongIdx = opt.originalIndex;
        }
      }

      optionsDistribution = rawOpts.map((opt) => ({
        ...opt,
        isTopDistractor: bestWrongIdx >= 0 && opt.originalIndex === bestWrongIdx,
      }));

      const topOpt = optionsDistribution.find((o) => o.isTopDistractor);
      if (topOpt) {
        topDistractor = {
          originalIndex: topOpt.originalIndex,
          label: topOpt.label,
          textSnippet: topOpt.textSnippet,
          count: topOpt.count,
          ratePct: topOpt.ratePct,
        };
      }
    }

    const tfSubItems: TfSubItemStat[] =
      m.type === "tf"
        ? Array.from(
            new Set([
              ...m.options.map((o) => o.index),
              ...Array.from(acc.tfSubStats.keys()),
            ]),
          )
            .sort((a, b) => a - b)
            .map((origSubIdx) => {
              const optMeta = m.options.find((o) => o.index === origSubIdx);
              const sub = acc.tfSubStats.get(origSubIdx) ?? {
                trueCount: 0,
                falseCount: 0,
                blankCount: 0,
                multipleCount: 0,
                correctCount: 0,
                expectedTrue: optMeta ? optMeta.isCorrect : null,
              };
              return {
                originalIndex: origSubIdx,
                label: optMeta?.label ?? LETTERS[origSubIdx] ?? String(origSubIdx + 1),
                textSnippet: optMeta?.textSnippet ?? `Item ${LETTERS[origSubIdx] ?? origSubIdx + 1}`,
                expectedTrue: sub.expectedTrue,
                trueCount: sub.trueCount,
                falseCount: sub.falseCount,
                blankCount: sub.blankCount,
                multipleCount: sub.multipleCount,
                correctCount: sub.correctCount,
                correctRatePct: pct(sub.correctCount, acc.attempts),
              };
            })
        : [];

    const correctRatePct =
      m.type === "tf" && acc.attempts > 0 && m.points > 0
        ? pct(acc.earnedSum / m.points, acc.attempts)
        : pct(acc.correct, acc.attempts);

    return {
      questionId: m.questionId,
      canonicalOrder: m.canonicalOrder,
      shortCode: m.shortCode || `Q.${m.canonicalOrder}`,
      stemSnippet: m.stemSnippet,
      type: m.type,
      points: m.points,
      attemptsCount: acc.attempts,
      correctCount: acc.correct,
      wrongCount: acc.wrong,
      blankCount: acc.blank,
      multipleMarkedCount: acc.multiple,
      correctRatePct,
      avgEarnedPoints: acc.attempts > 0 ? round2(acc.earnedSum / acc.attempts) : 0,
      topDistractor,
      optionsDistribution,
      tfSubItems,
    };
  });

  const hardestQuestions = questions
    .filter((q) => q.type !== "open")
    .slice()
    .sort((a, b) => a.correctRatePct - b.correctRatePct || a.canonicalOrder - b.canonicalOrder)
    .map((q) => ({
      questionId: q.questionId,
      canonicalOrder: q.canonicalOrder,
      shortCode: q.shortCode,
      stemSnippet: q.stemSnippet,
      correctRatePct: q.correctRatePct,
      blankCount: q.blankCount,
      multipleMarkedCount: q.multipleMarkedCount,
      topDistractorLabel: q.topDistractor?.label ?? null,
      topDistractorRatePct: q.topDistractor?.ratePct ?? null,
    }));

  return {
    summary: computeSummaryStats(params.submissions),
    scoreBands: buildScoreBands(params.submissions),
    questions,
    hardestQuestions,
  };
}

export function computeCrossClassExamAnalytics(params: {
  classJobs: ClassJobAnalyticsInput[];
  submissionsByJob: Array<{ jobId: string; submissions: AnalyticsSubmissionInput[] }>;
}): CrossClassExamAnalytics {
  const allSubs = params.submissionsByJob.flatMap((j) => j.submissions);
  const overallSummary = computeSummaryStats(allSubs);

  const classes: CrossClassRow[] = params.classJobs.map((cj) => ({
    jobId: cj.jobId,
    publicJobCode: cj.publicJobCode,
    className: cj.className,
    summary: cj.analytics.summary,
  }));

  const questionMap = new Map<
    string,
    {
      questionId: string;
      canonicalOrder: number;
      shortCode: string;
      stemSnippet: string;
      type: "mc" | "tf" | "open";
      byClass: CrossClassQuestionComparison["byClass"];
      weightedSum: number;
      totalAttempts: number;
    }
  >();

  for (const cj of params.classJobs) {
    for (const q of cj.analytics.questions) {
      let bucket = questionMap.get(q.questionId);
      if (!bucket) {
        bucket = {
          questionId: q.questionId,
          canonicalOrder: q.canonicalOrder,
          shortCode: q.shortCode,
          stemSnippet: q.stemSnippet,
          type: q.type,
          byClass: [],
          weightedSum: 0,
          totalAttempts: 0,
        };
        questionMap.set(q.questionId, bucket);
      }
      bucket.byClass.push({
        jobId: cj.jobId,
        publicJobCode: cj.publicJobCode,
        className: cj.className,
        attemptsCount: q.attemptsCount,
        correctRatePct: q.correctRatePct,
        topDistractorLabel: q.topDistractor?.label ?? null,
      });
      bucket.weightedSum += q.correctRatePct * q.attemptsCount;
      bucket.totalAttempts += q.attemptsCount;
    }
  }

  const questionsComparison: CrossClassQuestionComparison[] = Array.from(questionMap.values())
    .sort((a, b) => a.canonicalOrder - b.canonicalOrder)
    .map((b) => ({
      questionId: b.questionId,
      canonicalOrder: b.canonicalOrder,
      shortCode: b.shortCode,
      stemSnippet: b.stemSnippet,
      type: b.type,
      overallCorrectRatePct:
        b.totalAttempts > 0 ? round2(b.weightedSum / b.totalAttempts) : 0,
      byClass: b.byClass,
    }));

  return {
    overallSummary,
    classes,
    questionsComparison,
  };
}
