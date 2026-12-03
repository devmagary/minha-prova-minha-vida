import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { buildQrPayloadFromKey, encodeSignedQrPayload } from "@mpmv/core";

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
}

const nativeEnv = vi.hoisted(async () => {
  const fsMod = await import("node:fs");
  const osMod = await import("node:os");
  const pathMod = await import("node:path");
  const tempRoot = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), "mpmv-native-test-"));
  const manipulateMock = vi.fn();
  return { tempRoot, manipulateMock };
});

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("expo-sqlite", async () => {
  const mod = (await import("node:sqlite" as string)) as {
    DatabaseSync: new (filename: string) => SqliteDbLike;
  };
  return {
    openDatabaseAsync: vi.fn(async () => {
      const db = new mod.DatabaseSync(":memory:");
      return {
        execAsync: async (sql: string) => {
          db.exec(sql);
        },
        runAsync: async (sql: string, params: unknown[] = []) => {
          return db.prepare(sql).run(...params);
        },
        getAllAsync: async <T,>(sql: string, params: unknown[] = []): Promise<T[]> => {
          return db.prepare(sql).all(...params) as T[];
        },
      };
    }),
  };
});

vi.mock("expo-file-system", async () => {
  const fsMod = await import("node:fs");
  const pathMod = await import("node:path");
  const env = await nativeEnv;

  class MockDirectory {
    uri: string;
    constructor(base: { uri: string }, name: string) {
      this.uri = pathMod.join(base.uri, name);
    }
    get exists(): boolean {
      return fsMod.existsSync(this.uri);
    }
    create(opts?: { intermediates?: boolean; idempotent?: boolean }): void {
      if (this.exists && opts?.idempotent) return;
      fsMod.mkdirSync(this.uri, { recursive: Boolean(opts?.intermediates) });
    }
  }

  class MockFile {
    uri: string;
    constructor(baseOrPath: string | { uri: string }, name?: string) {
      this.uri =
        typeof baseOrPath === "string"
          ? baseOrPath
          : pathMod.join(baseOrPath.uri, name || "");
    }
    async copy(dest: MockFile): Promise<void> {
      fsMod.copyFileSync(this.uri, dest.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      document: { uri: env.tempRoot },
    },
  };
});

vi.mock("expo-image-manipulator", async () => {
  const env = await nativeEnv;
  return {
    SaveFormat: { JPEG: "jpeg", PNG: "png" },
    manipulateAsync: env.manipulateMock,
  };
});

import { extractTokenFromCallback } from "../src/lib/authCallback";
import { compressOmrPhoto, MAX_OMR_IMAGE_BYTES } from "../src/lib/imageCompression";
import {
  deleteSyncedQueueRows,
  getAllConfigEntries,
  insertQueueRow,
  listPendingQueueRows,
  listQueueRows,
  markQueueRowError,
  markQueueRowSynced,
  persistQueuePhoto,
  resetQueueRowPending,
  setConfigEntry,
} from "../src/lib/mobileStorage.native";
import { evaluateScannedQr } from "../src/lib/scannerQr";

describe("Runtime Nativo Android/iOS (SQLite C, FileSystem SDK 58, Compressor, OAuth & CameraView QR)", () => {
  afterAll(async () => {
    const env = await nativeEnv;
    fs.rmSync(env.tempRoot, { recursive: true, force: true });
  });

  it("executa SQLite 3 nativo e copia fotos no diretório omr-queue via FileSystem SDK 58", async () => {
    const env = await nativeEnv;
    await setConfigEntry("api_url", "http://192.168.0.81:3000");
    await setConfigEntry("api_url", "http://192.168.0.82:3000");
    const cfg = await getAllConfigEntries();
    expect(cfg.find((c) => c.key === "api_url")?.value).toBe("http://192.168.0.82:3000");

    const srcPhoto = path.join(env.tempRoot, "camera-capture.jpg");
    fs.writeFileSync(srcPhoto, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
    const savedPhotoPath = await persistQueuePhoto(srcPhoto, "scan_sqlite_1");
    expect(savedPhotoPath).toContain("omr-queue");
    expect(fs.existsSync(savedPhotoPath)).toBe(true);

    await insertQueueRow({
      id: "scan_sqlite_1",
      photo_uri: savedPhotoPath,
      qr_raw: "MPMV1:payload.sig",
      variation_code: "MP-NAT01.0",
      job_code: "MP-NAT01",
      student_id: null,
      discursive_score: 1.5,
      status: "pending",
      result_json: null,
      error_message: null,
      created_at: new Date().toISOString(),
    });

    expect(await listQueueRows()).toHaveLength(1);
    expect(await listPendingQueueRows()).toHaveLength(1);

    await markQueueRowError("scan_sqlite_1", "Timeout temporário");
    const afterErr = await listPendingQueueRows();
    expect(afterErr).toHaveLength(1);
    expect(afterErr[0]?.status).toBe("error");

    await resetQueueRowPending("scan_sqlite_1");
    expect((await listPendingQueueRows())[0]?.status).toBe("pending");

    await markQueueRowSynced("scan_sqlite_1", JSON.stringify({ finalScore: 9.5 }));
    expect(await listPendingQueueRows()).toHaveLength(0);

    await deleteSyncedQueueRows();
    expect(await listQueueRows()).toHaveLength(0);
  });

  it("itera qualidade nativa em compressOmrPhoto até ficar <= 350 KB", async () => {
    const env = await nativeEnv;
    const oversizedBase64 = "A".repeat(540_000); // ~405 KB
    const compactBase64 = "B".repeat(320_000); // ~240 KB

    env.manipulateMock
      .mockResolvedValueOnce({ uri: "file:///tmp/attempt1.jpg", base64: oversizedBase64 })
      .mockResolvedValueOnce({ uri: "file:///tmp/attempt2.jpg", base64: compactBase64 });

    const out = await compressOmrPhoto("file:///tmp/raw-camera.jpg");
    expect(env.manipulateMock).toHaveBeenCalledTimes(2);
    expect(out.uri).toBe("file:///tmp/attempt2.jpg");
    expect(out.sizeBytes).toBeLessThanOrEqual(MAX_OMR_IMAGE_BYTES);
    expect(out.sizeKb).toBeLessThanOrEqual(350);
  });

  it("extrai token e e-mail do callback OAuth mpmv://auth/callback (fragment, query e inválido)", () => {
    const frag = extractTokenFromCallback(
      "mpmv://auth/callback#access_token=tok_native_123&email=prof@escola.edu.br",
    );
    expect(frag).toEqual({
      accessToken: "tok_native_123",
      email: "prof@escola.edu.br",
    });

    const query = extractTokenFromCallback("mpmv://auth/callback?token=tok_q_456");
    expect(query).toEqual({ accessToken: "tok_q_456", email: null });

    const malformed = extractTokenFromCallback(":::url-invalida:::");
    expect(malformed).toEqual({ accessToken: null, email: null });
  });

  it("processa eventos da câmera nativa (QR nominal, QR avulso, debounce duplicado e fraude HMAC)", () => {
    const secret = "segredo-camera-nativa-64-chars-abcdef";
    const nominalPayload = buildQrPayloadFromKey({
      jobCode: "MP-CAM01",
      variationIndex: 0,
      student: { id: "st-1", name: "Ana Silva", code: "2026001" },
      tfScoringMode: "proportional",
      answerKey: [{ order: 1, questionId: "q1", type: "mc", points: 10, correctIndex: 2 }],
      optionCountsByOrder: { 1: 4 },
    });
    const nominalQr = encodeSignedQrPayload(nominalPayload, secret);

    const okNominal = evaluateScannedQr(nominalQr, null, secret);
    expect(okNominal.status).toBe("valid");
    if (okNominal.status === "valid") {
      expect(okNominal.payload.st?.name).toBe("Ana Silva");
      expect(okNominal.payload.vc).toBe("MP-CAM01.0");
    }

    const dup = evaluateScannedQr(nominalQr, nominalQr, secret);
    expect(dup.status).toBe("ignored");

    const tampered = evaluateScannedQr(`${nominalQr}Z`, null, secret);
    expect(tampered.status).toBe("invalid");

    const avulsaPayload = buildQrPayloadFromKey({
      jobCode: "MP-CAM02",
      variationIndex: 1,
      tfScoringMode: "proportional",
      answerKey: [{ order: 1, questionId: "q1", type: "mc", points: 10, correctIndex: 0 }],
      optionCountsByOrder: { 1: 4 },
    });
    const avulsaQr = encodeSignedQrPayload(avulsaPayload, secret);
    const okAvulsa = evaluateScannedQr(avulsaQr, nominalQr, secret);
    expect(okAvulsa.status).toBe("valid");
    if (okAvulsa.status === "valid") {
      expect(okAvulsa.payload.st).toBeUndefined();
      expect(okAvulsa.payload.vc).toBe("MP-CAM02.1");
    }
  });
});
