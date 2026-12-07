import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildQrPayloadFromKey,
  decodeAndVerifyQrPayload,
  encodeSignedQrPayload,
  encodeSignedQrPayloadV1,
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
    expect(encoded.startsWith("MPMV2:")).toBe(true);
    const decoded = decodeAndVerifyQrPayload(encoded, secret);
    expect(decoded.valid).toBe(true);
    if (decoded.valid) {
      expect(decoded.payload.vc).toBe("2026001.0");
      expect(decoded.payload.st?.name).toBe("João Pedro Gonçalves");
    }

    // Retrocompatibilidade total com QR MPMV1: ja impresso
    const encodedV1 = encodeSignedQrPayloadV1(payload, secret);
    expect(encodedV1.startsWith("MPMV1:")).toBe(true);
    const decodedV1 = decodeAndVerifyQrPayload(encodedV1, secret);
    expect(decodedV1.valid).toBe(true);
    if (decodedV1.valid && decoded.valid) {
      expect(decodedV1.payload).toEqual(decoded.payload);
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

  it("gera MPMV2 compacto (< 130 chars) para 40 MC e preserva roundtrip de 40 questoes mistas", () => {
    const secret = "segredo-simulado-40q-2026";
    const mc40AnswerKey = Array.from({ length: 40 }, (_, idx) => ({
      order: idx + 1,
      questionId: `q-${idx + 1}`,
      type: "mc" as const,
      points: 0.25,
      correctIndex: idx % 5,
    }));
    const optionCounts40 = Object.fromEntries(mc40AnswerKey.map((q) => [q.order, 5]));
    const payloadMc40 = buildQrPayloadFromKey({
      jobCode: "SG-40MC01",
      variationIndex: 0,
      tfScoringMode: "proportional",
      answerKey: mc40AnswerKey,
      optionCountsByOrder: optionCounts40,
    });
    const encodedMc40 = encodeSignedQrPayload(payloadMc40, secret);
    expect(encodedMc40.startsWith("MPMV2:")).toBe(true);
    expect(encodedMc40.length).toBeLessThan(130);
    const decodedMc40 = decodeAndVerifyQrPayload(encodedMc40, secret);
    expect(decodedMc40).toEqual({ valid: true, payload: payloadMc40 });

    // Prova mista de 40 questoes: 34 MC (com n variados), 4 V/F, 2 Discursivas e aluno com acentuacao e ponto/ponto-e-virgula
    const mixedKey = Array.from({ length: 40 }, (_, idx) => {
      const order = idx + 1;
      if (order >= 35 && order <= 38) {
        return {
          order,
          questionId: `m-${order}`,
          type: "tf" as const,
          points: 0.5,
          tfKey: [order % 2 === 0, true, order % 3 === 0],
        };
      }
      if (order >= 39) {
        return {
          order,
          questionId: `m-${order}`,
          type: "open" as const,
          points: 1.5,
        };
      }
      return {
        order,
        questionId: `m-${order}`,
        type: "mc" as const,
        points: order === 1 ? 0.5 : 0.25,
        correctIndex: order % (order % 7 === 0 ? 4 : 5),
      };
    });
    const mixedCounts = Object.fromEntries(
      mixedKey.map((q) => [q.order, q.type === "tf" ? 3 : q.type === "open" ? 0 : q.order % 7 === 0 ? 4 : 5]),
    );
    const payloadMixed = buildQrPayloadFromKey({
      jobCode: "EX-40MIX.1",
      variationIndex: 7,
      tfScoringMode: "all_or_nothing",
      answerKey: mixedKey,
      optionCountsByOrder: mixedCounts,
      student: {
        id: "st;01|a.b",
        code: "2026.999;A",
        name: "Ana Júlia Guimarães da Conceição",
      },
    });
    const encodedMixed = encodeSignedQrPayload(payloadMixed, secret);
    expect(encodedMixed.startsWith("MPMV2:")).toBe(true);
    expect(encodedMixed.length).toBeLessThan(300);
    const decodedMixed = decodeAndVerifyQrPayload(encodedMixed, secret);
    expect(decodedMixed).toEqual({ valid: true, payload: payloadMixed });
  });
});
