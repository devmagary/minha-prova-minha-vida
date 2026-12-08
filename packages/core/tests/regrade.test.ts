import { describe, expect, it } from "vitest";
import {
  applyRegradeToVariationKey,
  applySubmissionQuestionOverrides,
  gradeSubmission,
  parseQuickAnswerKey,
  projectStudentResult,
  recomputeSubmissionFromAnswerKey,
  type AnswerKeyQuestion,
  type FullSubmissionView,
} from "../src/index";

describe("regrade & manual bubble overrides", () => {
  const baseAnswerKey: AnswerKeyQuestion[] = [
    { order: 1, questionId: "q1", type: "mc", points: 2, correctIndex: 1 },
    { order: 2, questionId: "q2", type: "mc", points: 2, correctIndex: 0 },
    { order: 3, questionId: "q3", type: "tf", points: 3, tfKey: [true, false, true] },
    { order: 4, questionId: "q4", type: "open", points: 3 },
  ];

  it("applies manual MC overrides (single, blank, multiple) and recalculates scores", () => {
    const existing = [
      { order: 1, type: "mc", status: "multiple_marked", selectedIndices: [0, 1], earnedPoints: 0 },
      { order: 2, type: "mc", status: "marked_single", selectedIndices: [0], earnedPoints: 2 },
      { order: 3, type: "tf", status: "marked_single", tfMarks: ["T", "F", "T"], earnedPoints: 3 },
      { order: 4, type: "open", status: "open", earnedPoints: 0 },
    ];

    const updated = applySubmissionQuestionOverrides({
      answerKey: baseAnswerKey,
      tfScoringMode: "proportional",
      existingDetectedAnswers: existing,
      overrides: [{ order: 1, selectedIndices: [1] }],
      discursiveScore: 2.5,
    });

    expect(updated.objectiveScore).toBe(7);
    expect(updated.discursiveScore).toBe(2.5);
    expect(updated.finalScore).toBe(9.5);
    expect(updated.maxScore).toBe(10);
    expect(updated.detectedAnswers[0]).toMatchObject({
      order: 1,
      status: "marked_single",
      selectedIndices: [1],
      earnedPoints: 2,
      isCorrect: true,
      manualOverride: true,
      needsReview: false,
    });

    // Clear Q2 to blank and mark Q1 as double
    const doubleAndBlank = applySubmissionQuestionOverrides({
      answerKey: baseAnswerKey,
      tfScoringMode: "proportional",
      existingDetectedAnswers: updated.detectedAnswers,
      overrides: [
        { order: 1, selectedIndices: [0, 2] },
        { order: 2, selectedIndices: [] },
      ],
      discursiveScore: 1,
    });

    expect(doubleAndBlank.objectiveScore).toBe(3);
    expect(doubleAndBlank.finalScore).toBe(4);
    expect(doubleAndBlank.detectedAnswers[0]?.status).toBe("multiple_marked");
    expect(doubleAndBlank.detectedAnswers[1]?.status).toBe("blank");
  });

  it("supports TF overrides in both proportional and all_or_nothing modes", () => {
    const existing = [
      { order: 1, type: "mc", status: "marked_single", selectedIndices: [1] },
      { order: 2, type: "mc", status: "marked_single", selectedIndices: [0] },
      { order: 3, type: "tf", status: "blank", tfMarks: ["blank", "blank", "blank"] },
      { order: 4, type: "open", status: "open" },
    ];

    const propResult = applySubmissionQuestionOverrides({
      answerKey: baseAnswerKey,
      tfScoringMode: "proportional",
      existingDetectedAnswers: existing,
      overrides: [{ order: 3, tfMarks: ["T", "F", "blank"] }], // 2 of 3 correct
      discursiveScore: 0,
    });
    expect(propResult.detectedAnswers[2]?.earnedPoints).toBe(2);
    expect(propResult.objectiveScore).toBe(6);

    const aonResult = applySubmissionQuestionOverrides({
      answerKey: baseAnswerKey,
      tfScoringMode: "all_or_nothing",
      existingDetectedAnswers: existing,
      overrides: [{ order: 3, tfMarks: ["T", "F", "blank"] }],
      discursiveScore: 0,
    });
    expect(aonResult.detectedAnswers[2]?.earnedPoints).toBe(0);
    expect(aonResult.objectiveScore).toBe(4);
  });

  it("awards full points when a question is annulled even if student left blank or wrong", () => {
    const graded = gradeSubmission({
      answerKey: [
        { order: 1, questionId: "q1", type: "mc", points: 2, correctIndex: 1, annulled: true },
        { order: 2, questionId: "q2", type: "mc", points: 2, correctIndex: 0 },
      ],
      responses: [
        { order: 1, type: "mc", selectedIndices: [3] },
        { order: 2, type: "mc", selectedIndices: [0] },
      ],
      tfScoringMode: "proportional",
    });

    expect(graded.objectiveScore).toBe(4);
    expect(graded.questionBreakdown[0]).toMatchObject({
      order: 1,
      earnedPoints: 2,
      isCorrect: true,
      needsReview: false,
      reason: "annulled",
    });

    const annulledKey = applyRegradeToVariationKey({
      answerKey: baseAnswerKey,
      questionOrder: [{ order: 2, questionId: "q2" }],
      targetQuestionId: "q2",
      action: "annul",
    });
    const recomputed = recomputeSubmissionFromAnswerKey({
      answerKey: annulledKey,
      tfScoringMode: "proportional",
      detectedAnswers: [
        { order: 1, type: "mc", status: "marked_single", selectedIndices: [1] },
        { order: 2, type: "mc", status: "blank", selectedIndices: [] },
        { order: 3, type: "tf", status: "marked_single", tfMarks: ["T", "F", "T"] },
        { order: 4, type: "open", status: "open" },
      ],
      discursiveScore: 2,
    });

    expect(recomputed.objectiveScore).toBe(7); // Q1 (2) + Q2 annulled (2) + Q3 (3)
    expect(recomputed.finalScore).toBe(9);
    expect(recomputed.detectedAnswers[1]?.isCorrect).toBe(true);
    expect(recomputed.detectedAnswers[1]?.needsReview).toBe(false);
  });

  it("remaps canonical key change correctly onto shuffled variations via optionOrder", () => {
    const shuffledVariationKey: AnswerKeyQuestion[] = [
      { order: 1, questionId: "q1", type: "mc", points: 5, correctIndex: 0 }, // was orig 2
      { order: 2, questionId: "q3", type: "tf", points: 5, tfKey: [true, false, true] },
    ];
    const questionOrder = [
      { order: 1, questionId: "q1", optionOrder: [2, 3, 0, 1] }, // canonical index 3 is at position 1
      { order: 2, questionId: "q3", optionOrder: [2, 1, 0] },
    ];

    const updatedMc = applyRegradeToVariationKey({
      answerKey: shuffledVariationKey,
      questionOrder,
      targetQuestionId: "q1",
      action: "change_key",
      canonicalCorrectIndex: 3,
    });
    expect(updatedMc[0]?.correctIndex).toBe(1);
    expect(updatedMc[0]?.annulled).toBe(false);

    const updatedTf = applyRegradeToVariationKey({
      answerKey: updatedMc,
      questionOrder,
      targetQuestionId: "q3",
      action: "change_key",
      canonicalTfKey: [false, true, false], // reversed order -> [false, true, false]
    });
    expect(updatedTf[1]?.tfKey).toEqual([false, true, false]);
  });

  it("awards full points when annulling an open discursive question without double-counting", () => {
    const detected = [
      { order: 1, type: "mc", status: "marked_single", selectedIndices: [1] },
      { order: 2, type: "mc", status: "marked_single", selectedIndices: [0] },
      { order: 3, type: "tf", status: "marked_single", tfMarks: ["T", "F", "T"] },
      { order: 4, type: "open", status: "open" },
    ];
    const annulledOpenKey: AnswerKeyQuestion[] = [
      { order: 1, questionId: "q1", type: "mc", points: 2, correctIndex: 1 },
      { order: 2, questionId: "q2", type: "mc", points: 2, correctIndex: 0 },
      { order: 3, questionId: "q3", type: "tf", points: 3, tfKey: [true, false, true] },
      { order: 4, questionId: "q4", type: "open", points: 3, annulled: true },
    ];

    const fromZero = recomputeSubmissionFromAnswerKey({
      answerKey: annulledOpenKey,
      tfScoringMode: "proportional",
      detectedAnswers: detected,
      discursiveScore: 0,
    });
    expect(fromZero.objectiveScore).toBe(7);
    expect(fromZero.discursiveScore).toBe(3);
    expect(fromZero.finalScore).toBe(10);
    expect(fromZero.detectedAnswers[3]?.earnedPoints).toBe(3);
    expect(fromZero.detectedAnswers[3]?.isCorrect).toBe(true);

    // No double counting if previous manual score was 2 before Q4 was annulled
    const fromPartial = recomputeSubmissionFromAnswerKey({
      answerKey: annulledOpenKey,
      tfScoringMode: "proportional",
      detectedAnswers: detected,
      discursiveScore: 2,
    });
    expect(fromPartial.discursiveScore).toBe(3);
    expect(fromPartial.finalScore).toBe(10);

    // Mixed: 2 open questions (3 pts each), Q4 annulled + Q5 graded 2.00
    const mixedKey: AnswerKeyQuestion[] = [
      { order: 1, questionId: "q1", type: "mc", points: 4, correctIndex: 0 },
      { order: 4, questionId: "q4", type: "open", points: 3, annulled: true },
      { order: 5, questionId: "q5", type: "open", points: 3, annulled: false },
    ];
    const mixedResult = recomputeSubmissionFromAnswerKey({
      answerKey: mixedKey,
      tfScoringMode: "proportional",
      detectedAnswers: [{ order: 1, type: "mc", status: "marked_single", selectedIndices: [0] }],
      discursiveScore: 2,
    });
    expect(mixedResult.objectiveScore).toBe(4);
    expect(mixedResult.discursiveScore).toBe(5); // 2 manual (for Q5) + 3 annulled (Q4)
    expect(mixedResult.finalScore).toBe(9);
  });

  it("parses glued and numbered quick answer keys without leaking prose letters", () => {
    expect(parseQuickAnswerKey("abcde")).toEqual([0, 1, 2, 3, 4]);
    expect(parseQuickAnswerKey("Gabarito: 1-A, 2.B, 3)C, Q4:D, q5:e")).toEqual([0, 1, 2, 3, 4]);
    expect(parseQuickAnswerKey("F G H")).toEqual([5, 6, 7]);
    expect(parseQuickAnswerKey("Prova de Matemática")).toEqual([]);
    expect(parseQuickAnswerKey("A ".repeat(80), 60)).toHaveLength(60);
  });

  it("projects annulled and correctness flags properly in student release portal", () => {
    const view: FullSubmissionView = {
      variationCode: "MP-123456.0",
      examTitle: "Prova Teste",
      studentName: "Maria Silva",
      enrollmentCode: "2026001",
      finalScore: 8,
      maxScore: 10,
      objectiveScore: 8,
      discursiveScore: 0,
      answerKey: [
        {
          order: 1,
          type: "mc",
          points: 5,
          correctAnswer: 1,
          studentAnswer: [1],
          earnedPoints: 5,
          isCorrect: true,
          annulled: false,
        },
        {
          order: 2,
          type: "mc",
          points: 3,
          correctAnswer: 0,
          studentAnswer: [2],
          earnedPoints: 3,
          isCorrect: true,
          annulled: true,
        },
      ],
    };

    const priv = projectStudentResult({ releaseLevel: "private", releaseAt: null }, view, true);
    expect(priv).toEqual({ status: "blocked", reason: "private", releaseAt: null });

    const invalid = projectStudentResult({ releaseLevel: "score_and_key", releaseAt: null }, view, false);
    expect(invalid).toEqual({ status: "invalid_credential" });

    const pubKey = projectStudentResult({ releaseLevel: "public_key", releaseAt: null }, view, false);
    expect(pubKey.status).toBe("ok");
    if (pubKey.status === "ok" && pubKey.releaseLevel === "public_key") {
      expect(pubKey.answerKey[1]?.annulled).toBe(true);
    }

    const full = projectStudentResult({ releaseLevel: "score_and_key", releaseAt: null }, view, true);
    expect(full.status).toBe("ok");
    if (full.status === "ok" && full.releaseLevel === "score_and_key") {
      expect(full.answerKey[0]?.isCorrect).toBe(true);
      expect(full.answerKey[1]?.annulled).toBe(true);
    }
  });
});
