import { describe, expect, it } from "vitest";
import { distributeExamScores, gradeSubmission } from "../src";

describe("Distribuidor de Nota Geral + Cadeado", () => {
  it("divide 10.00 igualmente entre 3 e 7 questões mantendo soma exata", () => {
    const r3 = distributeExamScores({
      targetTotal: 10,
      mode: "target_auto",
      items: [
        { id: "q1", points: 0, locked: false },
        { id: "q2", points: 0, locked: false },
        { id: "q3", points: 0, locked: false },
      ],
    });
    expect(r3.status).toBe("ok");
    expect(r3.currentTotal).toBe(10);
    expect(r3.items.map((i) => i.points)).toEqual([3.34, 3.33, 3.33]);

    const r7 = distributeExamScores({
      targetTotal: 10,
      mode: "target_auto",
      items: Array.from({ length: 7 }, (_, i) => ({
        id: `q${i}`,
        points: 0,
        locked: false,
      })),
    });
    expect(r7.status).toBe("ok");
    expect(r7.currentTotal).toBe(10);
    expect(r7.items.reduce((a, b) => Math.round((a + b.points) * 100) / 100, 0)).toBe(10);
  });

  it("respeita questões travadas (cadeado) e redistribui o restante entre destravadas", () => {
    const res = distributeExamScores({
      targetTotal: 10,
      mode: "target_auto",
      step: 0.05,
      items: [
        { id: "q1", points: 4.0, locked: true },
        { id: "q2", points: 1.0, locked: false },
        { id: "q3", points: 1.0, locked: false },
      ],
    });
    expect(res.status).toBe("ok");
    expect(res.items.map((i) => i.points)).toEqual([4.0, 3.0, 3.0]);
  });

  it("detecta overflow quando soma das questões travadas supera a nota alvo", () => {
    const res = distributeExamScores({
      targetTotal: 10,
      mode: "target_auto",
      items: [
        { id: "q1", points: 6.5, locked: true },
        { id: "q2", points: 5.0, locked: true },
        { id: "q3", points: 2.0, locked: false },
      ],
    });
    expect(res.status).toBe("overflow");
    expect(res.overflowBy).toBe(1.5);
  });

  it("mantém soma manual no modo free_sum", () => {
    const res = distributeExamScores({
      targetTotal: 10,
      mode: "free_sum",
      items: [
        { id: "q1", points: 3.5, locked: false },
        { id: "q2", points: 4.0, locked: false },
      ],
    });
    expect(res.status).toBe("ok");
    expect(res.currentTotal).toBe(7.5);
    expect(res.delta).toBe(2.5);
  });
});

describe("Avaliador Unificado MC + V/F + Discursiva", () => {
  const answerKey = [
    { order: 1, questionId: "q1", type: "mc" as const, points: 2, correctIndex: 1 },
    {
      order: 2,
      questionId: "q2",
      type: "tf" as const,
      points: 4,
      tfKey: [true, false, true, false],
    },
    { order: 3, questionId: "q3", type: "open" as const, points: 4 },
  ];

  it("calcula V/F proporcional e flag de revisão em marcação múltipla", () => {
    const res = gradeSubmission({
      answerKey,
      tfScoringMode: "proportional",
      responses: [
        { order: 1, type: "mc", selectedIndices: [0, 1], status: "multiple_marked" },
        { order: 2, type: "tf", items: ["T", "F", "F", "F"] }, // 3 de 4 acertos -> 3.0
        { order: 3, type: "open", manualScore: 3.5 },
      ],
    });

    expect(res.needsReview).toBe(true);
    expect(res.objectiveScore).toBe(3);
    expect(res.discursiveScore).toBe(3.5);
    expect(res.finalScore).toBe(6.5);
    expect(res.maxScore).toBe(10);
  });

  it("calcula V/F tudo-ou-nada exigindo 100% de acerto nos itens", () => {
    const partial = gradeSubmission({
      answerKey,
      tfScoringMode: "all_or_nothing",
      responses: [
        { order: 1, type: "mc", selectedIndices: [1], status: "marked_single" },
        { order: 2, type: "tf", items: ["T", "F", "F", "F"] },
      ],
    });
    expect(partial.objectiveScore).toBe(2);

    const exact = gradeSubmission({
      answerKey,
      tfScoringMode: "all_or_nothing",
      responses: [
        { order: 1, type: "mc", selectedIndices: [1], status: "marked_single" },
        { order: 2, type: "tf", items: ["T", "F", "T", "F"] },
      ],
    });
    expect(exact.objectiveScore).toBe(6);
  });
});
