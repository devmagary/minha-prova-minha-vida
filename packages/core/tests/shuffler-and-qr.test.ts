import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildQrPayloadFromKey,
  decodeAndVerifyQrPayload,
  encodeSignedQrPayload,
  generateExamVariation,
  hmacSha256Hex,
  type ExamQuestionForShuffle,
} from "../src";

describe("Embaralhamento Determinístico e QR Codec Assinado", () => {
  const sampleQuestions: ExamQuestionForShuffle[] = [
    {
      questionId: "q-mc-1",
      type: "mc",
      points: 5,
      options: [
        { id: "a", text: "Correta", isCorrect: true },
        { id: "b", text: "Errada 1", isCorrect: false },
        { id: "c", text: "Errada 2", isCorrect: false },
        { id: "d", text: "Errada 3", isCorrect: false },
      ],
    },
    {
      questionId: "q-tf-1",
      type: "tf",
      points: 5,
      options: [
        { id: "1", text: "Afirmação 1", isCorrect: true },
        { id: "2", text: "Afirmação 2", isCorrect: false },
      ],
    },
  ];

  it("gera variações determinísticas e atualiza o gabarito embaralhado", () => {
    const v0a = generateExamVariation({
      jobCode: "2026001",
      variationIndex: 0,
      questions: sampleQuestions,
      randomizationMode: "full",
    });
    const v0b = generateExamVariation({
      jobCode: "2026001",
      variationIndex: 0,
      questions: sampleQuestions,
      randomizationMode: "full",
    });
    expect(v0a).toEqual(v0b);

    const mcInst = v0a.questions.find((q) => q.questionId === "q-mc-1")!;
    const mcKey = v0a.answerKey.find((q) => q.questionId === "q-mc-1")!;
    expect(mcInst.shuffledOptions[mcKey.correctIndex!]?.isCorrect).toBe(true);
  });

  it("gera HMAC-SHA256 idêntico ao node:crypto e rejeita QR adulterado", () => {
    const secret = "chave-secreta-mpmv-teste-123";
    const nodeHex = createHmac("sha256", secret).update("abc123").digest("hex");
    expect(hmacSha256Hex(secret, "abc123")).toBe(nodeHex);

    // Paridade com chave > 64 bytes (bloco HMAC) e acentuacao UTF-8
    const longKey = "chave-muito-longa-ultrapassando-64-bytes-para-testar-hash-da-chave-em-hmac-sha256-mpmv";
    const utf8Msg = "Prova de Matemática · Turma Ação & Reação π≈3,14";
    expect(hmacSha256Hex(longKey, utf8Msg)).toBe(
      createHmac("sha256", longKey).update(utf8Msg, "utf8").digest("hex"),
    );

    const v0 = generateExamVariation({
      jobCode: "2026001",
      variationIndex: 0,
      questions: sampleQuestions,
      randomizationMode: "questions_and_items",
    });

    const payload = buildQrPayloadFromKey({
      jobCode: "2026001",
      variationIndex: 0,
      tfScoringMode: "proportional",
      answerKey: v0.answerKey,
      optionCountsByOrder: { 1: v0.questions[0]!.shuffledOptions.length, 2: v0.questions[1]!.shuffledOptions.length },
      student: { id: "stu-1", code: "2026999", name: "João Pedro Gonçalves" },
    });

    const encoded = encodeSignedQrPayload(payload, secret);
    const decoded = decodeAndVerifyQrPayload(encoded, secret);
    expect(decoded.valid).toBe(true);
    if (decoded.valid) {
      expect(decoded.payload.vc).toBe("2026001.0");
      expect(decoded.payload.st?.name).toBe("João Pedro Gonçalves");
    }

    const tampered = encoded.slice(0, -1) + (encoded.endsWith("a") ? "b" : "a");
    expect(decodeAndVerifyQrPayload(tampered, secret)).toEqual({
      valid: false,
      reason: "invalid_signature",
    });

    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      expect(decodeAndVerifyQrPayload(encoded, secret).valid).toBe(true);
    }
    const avgMs = (performance.now() - t0) / 20;
    expect(avgMs).toBeLessThan(5);
  });
});
