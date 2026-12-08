import { describe, expect, it } from "vitest";
import {
  computeCrossClassExamAnalytics,
  computeJobPedagogicalAnalytics,
  type AnalyticsQuestionMeta,
  type AnalyticsSubmissionInput,
  type AnalyticsVariationInput,
} from "../src/grading/analytics";

describe("Pedagogical Analytics (des-embaralhamento e comparativo)", () => {
  const questionsMeta: AnalyticsQuestionMeta[] = [
    {
      questionId: "q-orig-1",
      canonicalOrder: 1,
      shortCode: "MAT-01",
      stemSnippet: "Quanto vale 2 + 2?",
      type: "mc",
      points: 5,
      options: [
        { index: 0, label: "a", textSnippet: "3", isCorrect: false },
        { index: 1, label: "b", textSnippet: "4 (correta)", isCorrect: true },
        { index: 2, label: "c", textSnippet: "5 (distrator comum)", isCorrect: false },
        { index: 3, label: "d", textSnippet: "6", isCorrect: false },
      ],
    },
    {
      questionId: "q-orig-2",
      canonicalOrder: 2,
      shortCode: "MAT-02",
      stemSnippet: "Julgue os itens:",
      type: "tf",
      points: 5,
      options: [
        { index: 0, label: "a", textSnippet: "Item original A (V)", isCorrect: true },
        { index: 1, label: "b", textSnippet: "Item original B (F)", isCorrect: false },
      ],
    },
  ];

  // Var 1 mantem ordem [q-orig-1 (options [2,0,1,3]), q-orig-2 (tf [1,0])]
  // Na Var 1, q-orig-1 impressa em ordem 1: disp 0 -> orig 2 ("5"), disp 1 -> orig 0 ("3"), disp 2 -> orig 1 ("4"), disp 3 -> orig 3 ("6")
  // Var 2 inverte ordem das questoes [q-orig-2, q-orig-1] e embaralha q-orig-1 com [1,3,0,2] (disp 3 -> orig 2 "5")
  const variations: AnalyticsVariationInput[] = [
    {
      id: "var-1",
      variationCode: "JOB1-V01",
      questionOrder: [
        { order: 1, questionId: "q-orig-1", optionOrder: [2, 0, 1, 3] },
        { order: 2, questionId: "q-orig-2", optionOrder: [1, 0] },
      ],
      answerKey: [
        { order: 1, questionId: "q-orig-1", type: "mc", points: 5, correctIndex: 2 },
        { order: 2, questionId: "q-orig-2", type: "tf", points: 5, tfKey: [false, true] },
      ],
    },
    {
      id: "var-2",
      variationCode: "JOB1-V02",
      questionOrder: [
        { order: 1, questionId: "q-orig-2", optionOrder: [0, 1] },
        { order: 2, questionId: "q-orig-1", optionOrder: [1, 3, 0, 2] },
      ],
      answerKey: [
        { order: 1, questionId: "q-orig-2", type: "tf", points: 5, tfKey: [true, false] },
        { order: 2, questionId: "q-orig-1", type: "mc", points: 5, correctIndex: 0 },
      ],
    },
  ];

  it("des-embaralha alternativas MC e agrupa mesmo distrator conceitual entre variacoes diferentes", () => {
    const submissions: AnalyticsSubmissionInput[] = [
      // Aluno 1 (Var 1): marcou letra impressa 'a' (disp 0 -> orig 2 "5" errado) e V/F [F, V] (correto)
      {
        id: "sub-1",
        variationId: "var-1",
        variationCode: "JOB1-V01",
        studentId: "s1",
        objectiveScore: 5,
        discursiveScore: 0,
        finalScore: 5,
        maxScore: 10,
        status: "confirmed",
        detectedAnswers: [
          { order: 1, type: "mc", status: "marked_single", selectedIndices: [0], maxPoints: 5, earnedPoints: 0, isCorrect: false },
          { order: 2, type: "tf", status: "marked_single", tfMarks: ["F", "T"], maxPoints: 5, earnedPoints: 5, isCorrect: true },
        ],
      },
      // Aluno 2 (Var 2): questao MC eh ordem 2! Marcou letra impressa 'd' (disp 3 -> orig 2 "5" errado) e V/F [T, T] (1/2)
      {
        id: "sub-2",
        variationId: "var-2",
        variationCode: "JOB1-V02",
        studentId: "s2",
        objectiveScore: 2.5,
        discursiveScore: 0,
        finalScore: 2.5,
        maxScore: 10,
        status: "confirmed",
        detectedAnswers: [
          { order: 1, type: "tf", status: "marked_single", tfMarks: ["T", "T"], maxPoints: 5, earnedPoints: 2.5, isCorrect: false },
          { order: 2, type: "mc", status: "marked_single", selectedIndices: [3], maxPoints: 5, earnedPoints: 0, isCorrect: false },
        ],
      },
      // Aluno 3 (Var 1): acertou MC (disp 2 -> orig 1 "4"), deixou V/F em branco
      {
        id: "sub-3",
        variationId: "var-1",
        variationCode: "JOB1-V01",
        studentId: "s3",
        objectiveScore: 5,
        discursiveScore: 0,
        finalScore: 5,
        maxScore: 10,
        status: "pending_review",
        detectedAnswers: [
          { order: 1, type: "mc", status: "marked_single", selectedIndices: [2], maxPoints: 5, earnedPoints: 5, isCorrect: true },
          { order: 2, type: "tf", status: "blank", tfMarks: ["blank", "blank"], maxPoints: 5, earnedPoints: 0, isCorrect: false },
        ],
      },
      // Aluno 4 (Var 2): dupla marcacao na MC
      {
        id: "sub-4",
        variationId: "var-2",
        variationCode: "JOB1-V02",
        studentId: "s4",
        objectiveScore: 5,
        discursiveScore: 0,
        finalScore: 5,
        maxScore: 10,
        status: "pending_review",
        detectedAnswers: [
          { order: 1, type: "tf", status: "marked_single", tfMarks: ["T", "F"], maxPoints: 5, earnedPoints: 5, isCorrect: true },
          { order: 2, type: "mc", status: "multiple_marked", selectedIndices: [0, 1], maxPoints: 5, earnedPoints: 0, isCorrect: false },
        ],
      },
    ];

    const res = computeJobPedagogicalAnalytics({ questionsMeta, variations, submissions });

    expect(res.summary.totalSubmissions).toBe(4);
    expect(res.summary.confirmedCount).toBe(2);
    expect(res.summary.pendingReviewCount).toBe(2);
    expect(res.summary.meanScore).toBe(4.38);
    expect(res.summary.medianScore).toBe(5);
    expect(res.summary.passRatePct).toBe(0);

    const q1 = res.questions.find((q) => q.questionId === "q-orig-1")!;
    expect(q1.attemptsCount).toBe(4);
    expect(q1.correctCount).toBe(1);
    expect(q1.multipleMarkedCount).toBe(1);
    // Ambos os erros 'a' da Var 1 e 'd' da Var 2 convergiram para originalIndex 2 ("5 (distrator comum)")
    expect(q1.topDistractor?.originalIndex).toBe(2);
    expect(q1.topDistractor?.label).toBe("c");
    expect(q1.topDistractor?.count).toBe(2);
    expect(q1.topDistractor?.ratePct).toBe(50);

    const q2 = res.questions.find((q) => q.questionId === "q-orig-2")!;
    expect(q2.blankCount).toBe(1);
    // Item original A (origIdx 0): sub1 V (var1 disp1), sub2 V, sub3 blank, sub4 V -> 3 acertos de 4 = 75%
    expect(q2.tfSubItems[0]?.correctCount).toBe(3);
    expect(q2.tfSubItems[0]?.correctRatePct).toBe(75);
    // Item original B (origIdx 1): sub1 F (var1 disp0), sub2 T (errado), sub3 blank, sub4 F -> 2 acertos de 4 = 50%
    expect(q2.tfSubItems[1]?.correctCount).toBe(2);
    expect(q2.tfSubItems[1]?.correctRatePct).toBe(50);
  });

  it("compara turmas lado a lado por questao", () => {
    const jobASubs: AnalyticsSubmissionInput[] = [
      {
        id: "a1",
        variationId: "var-1",
        variationCode: "JOB1-V01",
        studentId: "s1",
        objectiveScore: 10,
        discursiveScore: 0,
        finalScore: 10,
        maxScore: 10,
        status: "confirmed",
        detectedAnswers: [
          { order: 1, type: "mc", status: "marked_single", selectedIndices: [2], maxPoints: 5, earnedPoints: 5, isCorrect: true },
          { order: 2, type: "tf", status: "marked_single", tfMarks: ["F", "T"], maxPoints: 5, earnedPoints: 5, isCorrect: true },
        ],
      },
    ];
    const jobBSubs: AnalyticsSubmissionInput[] = [
      {
        id: "b1",
        variationId: "var-2",
        variationCode: "JOB1-V02",
        studentId: "s2",
        objectiveScore: 5,
        discursiveScore: 0,
        finalScore: 5,
        maxScore: 10,
        status: "confirmed",
        detectedAnswers: [
          { order: 1, type: "tf", status: "marked_single", tfMarks: ["T", "F"], maxPoints: 5, earnedPoints: 5, isCorrect: true },
          { order: 2, type: "mc", status: "marked_single", selectedIndices: [3], maxPoints: 5, earnedPoints: 0, isCorrect: false },
        ],
      },
    ];

    const aAnalytics = computeJobPedagogicalAnalytics({ questionsMeta, variations, submissions: jobASubs });
    const bAnalytics = computeJobPedagogicalAnalytics({ questionsMeta, variations, submissions: jobBSubs });

    const cross = computeCrossClassExamAnalytics({
      classJobs: [
        { jobId: "job-a", publicJobCode: "TURMA-A", className: "3º Ano A", analytics: aAnalytics },
        { jobId: "job-b", publicJobCode: "TURMA-B", className: "3º Ano B", analytics: bAnalytics },
      ],
      submissionsByJob: [
        { jobId: "job-a", submissions: jobASubs },
        { jobId: "job-b", submissions: jobBSubs },
      ],
    });

    expect(cross.overallSummary.totalSubmissions).toBe(2);
    expect(cross.overallSummary.meanScore).toBe(7.5);
    expect(cross.classes).toHaveLength(2);
    expect(cross.questionsComparison[0]?.byClass[0]?.correctRatePct).toBe(100);
    expect(cross.questionsComparison[0]?.byClass[1]?.correctRatePct).toBe(0);
    expect(cross.questionsComparison[0]?.overallCorrectRatePct).toBe(50);
  });
});
