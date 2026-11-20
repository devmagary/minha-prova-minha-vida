import { describe, expect, it } from "vitest";
import {
  LAYOUT_PRESETS,
  createLayoutFromPreset,
  projectStudentResult,
  type FullSubmissionView,
} from "../src";

describe("Layout Presets e Ultra-Compacto 0,5 cm", () => {
  it("define exatamente os 5 modos incluindo ultra_compact com margens de 0.5cm", () => {
    expect(Object.keys(LAYOUT_PRESETS)).toEqual([
      "standard_2col",
      "standard_1col",
      "economic",
      "ultra_compact",
      "accessibility",
    ]);

    const ultra = createLayoutFromPreset("ultra_compact");
    expect(ultra.marginsCm).toEqual({ top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 });
    expect(ultra.columns).toBe(2);
    expect(ultra.compactHeader).toBe(true);
    expect(ultra.duplex).toBe(true);
    expect(ultra.paperSize).toBe("a4");
  });

  it("permite sobrescrever fonte, tamanho, folha, frente e verso e idioma livremente", () => {
    const custom = createLayoutFromPreset("ultra_compact", {
      fontFamily: "times",
      fontSizePt: 11.5,
      paperSize: "letter",
      duplex: false,
      examLanguage: "es",
      answerSheetPosition: "separate_sheet",
    });

    expect(custom.fontFamily).toBe("times");
    expect(custom.fontSizePt).toBe(11.5);
    expect(custom.paperSize).toBe("letter");
    expect(custom.duplex).toBe(false);
    expect(custom.examLanguage).toBe("es");
    expect(custom.answerSheetPosition).toBe("separate_sheet");
    expect(custom.marginsCm.left).toBe(0.5);
  });
});

describe("Portal Controlado de Resultados (4 Níveis)", () => {
  const sampleData: FullSubmissionView = {
    variationCode: "2026001.0",
    examTitle: "Avaliação de Matemática",
    studentName: "Maria Clara",
    enrollmentCode: "2026123",
    finalScore: 8.5,
    maxScore: 10,
    objectiveScore: 6.5,
    discursiveScore: 2,
    answerKey: [
      { order: 1, type: "mc", points: 2, correctAnswer: 3, studentAnswer: 3, earnedPoints: 2 },
    ],
    scanImageUrl: "https://storage.local/scans/2026001_0.jpg",
  };

  it("bloqueia acesso quando releaseLevel = private ou releaseAt está no futuro", () => {
    const priv = projectStudentResult(
      { releaseLevel: "private", releaseAt: null },
      sampleData,
      true,
    );
    expect(priv).toEqual({ status: "blocked", reason: "private", releaseAt: null });

    const future = new Date(Date.now() + 60_000).toISOString();
    const sched = projectStudentResult(
      { releaseLevel: "score_and_key", releaseAt: future },
      sampleData,
      true,
    );
    expect(sched).toEqual({
      status: "blocked",
      reason: "scheduled_future",
      releaseAt: future,
    });
  });

  it("exige credencial para score_only e omite gabarito e espelho", () => {
    const denied = projectStudentResult(
      { releaseLevel: "score_only", releaseAt: null },
      sampleData,
      false,
    );
    expect(denied).toEqual({ status: "invalid_credential" });

    const allowed = projectStudentResult(
      { releaseLevel: "score_only", releaseAt: null },
      sampleData,
      true,
    );
    expect(allowed.status).toBe("ok");
    if (allowed.status === "ok" && allowed.releaseLevel === "score_only") {
      expect(allowed.finalScore).toBe(8.5);
      expect("answerKey" in allowed).toBe(false);
      expect("scanImageUrl" in allowed).toBe(false);
    }
  });

  it("entrega espelho e gabarito em score_and_key, e apenas gabarito em public_key", () => {
    const full = projectStudentResult(
      { releaseLevel: "score_and_key", releaseAt: null },
      sampleData,
      true,
    );
    expect(full).toMatchObject({
      status: "ok",
      releaseLevel: "score_and_key",
      finalScore: 8.5,
      scanImageUrl: sampleData.scanImageUrl,
    });

    const pub = projectStudentResult(
      { releaseLevel: "public_key", releaseAt: null },
      sampleData,
      false,
    );
    expect(pub.status).toBe("ok");
    if (pub.status === "ok" && pub.releaseLevel === "public_key") {
      expect("finalScore" in pub).toBe(false);
      expect(pub.answerKey).toEqual([{ order: 1, type: "mc", points: 2, correctAnswer: 3 }]);
    }
  });
});
