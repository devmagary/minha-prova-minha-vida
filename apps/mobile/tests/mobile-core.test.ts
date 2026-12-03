import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildQrPayloadFromKey,
  decodeAndVerifyQrPayload,
  encodeSignedQrPayload,
} from "@mpmv/core";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      hostUri: "192.168.0.81:8081",
    },
  },
}));

vi.mock("@react-native-community/netinfo", () => ({
  default: {
    fetch: vi.fn(async () => ({ isConnected: true })),
  },
}));

vi.mock("../src/lib/mobileStorage", async () => {
  return await import("../src/lib/mobileStorage.web");
});

import NetInfo from "@react-native-community/netinfo";
import { fetchJobs, loginTeacher, uploadOmrPhoto } from "../src/lib/api";
import {
  clearSyncedScans,
  enqueueOfflineScan,
  getPendingQueueCount,
  listQueuedScans,
  retrySingleQueuedScan,
  syncPendingScans,
} from "../src/lib/offlineQueue";
import {
  loadAppSettings,
  PRODUCTION_DEFAULT_API_URL,
  resolveDefaultApiBaseUrl,
  saveAppSettings,
  saveDeveloperApiUrl,
} from "../src/lib/settings";

describe("App Mobile — QR HMAC JS Puro, Settings, Fila Offline e API", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    vi.clearAllMocks();
    await saveAppSettings({
      apiBaseUrl: "http://localhost:3000",
      authToken: "token-teste-mobile",
      teacherEmail: "prof.mobile@escola.edu.br",
      qrHmacSecret: "segredo-mobile-teste-64-chars",
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("valida QR HMAC-SHA256 sem node:crypto em < 5 ms", () => {
    const secret = "segredo-mobile-teste-64-chars";
    const payload = buildQrPayloadFromKey({
      jobCode: "MP-MOB01",
      variationIndex: 0,
      tfScoringMode: "proportional",
      answerKey: [
        { order: 1, questionId: "q1", type: "mc", points: 5, correctIndex: 1 },
        { order: 2, questionId: "q2", type: "tf", points: 5, tfKey: [true, false] },
      ],
      optionCountsByOrder: { 1: 4, 2: 2 },
    });
    const qr = encodeSignedQrPayload(payload, secret);

    // Warm-up
    expect(decodeAndVerifyQrPayload(qr, secret).valid).toBe(true);

    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const res = decodeAndVerifyQrPayload(qr, secret);
      times.push(performance.now() - t0);
      expect(res.valid).toBe(true);
    }
    const sorted = [...times].sort((a, b) => a - b);
    const meanMs = Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(3));
    const p99Ms = Number(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.99) - 1)]!.toFixed(3));
    const maxMs = Number(sorted[sorted.length - 1]!.toFixed(3));
    console.log(`QR_BENCH_JSON:${JSON.stringify({ runs: times.length, meanMs, p99Ms, maxMs })}`);
    expect(meanMs).toBeLessThan(5);
    expect(p99Ms).toBeLessThan(5);

    const bad = decodeAndVerifyQrPayload(`${qr}X`, secret);
    expect(bad.valid).toBe(false);
  });

  it("salva e carrega configurações com Bearer token e URL", async () => {
    const s = await loadAppSettings();
    expect(s.apiBaseUrl).toBe("http://localhost:3000");
    expect(s.authToken).toBe("token-teste-mobile");
    expect(s.teacherEmail).toBe("prof.mobile@escola.edu.br");
  });

  it("recupera de cold start 503 em fetchJobs e injeta Bearer token", async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    let attempt = 0;
    globalThis.fetch = vi.fn(async (input, init) => {
      attempt += 1;
      const headers = new Headers(init?.headers);
      calls.push({ url: String(input), auth: headers.get("Authorization") });
      if (attempt === 1) {
        return new Response("Cold start", { status: 503 });
      }
      return new Response(JSON.stringify({ jobs: [{ id: "j1", publicJobCode: "MP-01" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const jobs = await fetchJobs();
    expect(jobs).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.auth).toBe("Bearer token-teste-mobile");
  });

  it("gerencia fila offline (enqueue, contagem, erro, retry e limpeza de enviadas)", async () => {
    const rec = await enqueueOfflineScan({
      photoUri: "data:image/jpeg;base64,/9j/4AAQ",
      qrRaw: "MPMV1:abc.sig",
      variationCode: "MP-MOB01.0",
      jobCode: "MP-MOB01",
      discursiveScore: 1.5,
    });
    expect(rec.status).toBe("pending");
    expect(await getPendingQueueCount()).toBe(1);

    // 1a tentativa falha no upload -> marca como error
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ error: "Motor ocupado" }), { status: 422 });
    }) as typeof fetch;
    const resFail = await syncPendingScans();
    expect(resFail).toEqual({ synced: 0, failed: 1 });
    let list = await listQueuedScans();
    expect(list[0]?.status).toBe("error");
    expect(list[0]?.errorMessage).toContain("Motor ocupado");

    // Retry com resposta 200 -> marca como synced e limpa
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          submission: {
            id: "sub-1",
            variationCode: "MP-MOB01.0",
            studentId: null,
            objectiveScore: 8,
            discursiveScore: 1.5,
            finalScore: 9.5,
            maxScore: 10,
            status: "confirmed",
          },
          omr: { needsReview: false, warnings: [] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await retrySingleQueuedScan(rec.id);
    expect(await getPendingQueueCount()).toBe(0);
    list = await listQueuedScans();
    expect(list[0]?.status).toBe("synced");

    await clearSyncedScans();
    expect(await listQueuedScans()).toHaveLength(0);

    // Upload direto com Blob garante multipart/form-data com authorization
    const blob = new Blob(["fake-jpg"], { type: "image/jpeg" });
    const uploaded = await uploadOmrPhoto({
      jobCode: "MP-MOB01",
      photoUri: "blob:local",
      fileBlob: blob,
      discursiveScore: 2,
    });
    expect(uploaded.submission.finalScore).toBe(9.5);
    expect(NetInfo.fetch).toHaveBeenCalled();
  });

  it("resolve servidor automaticamente (Vercel prod, Expo Go LAN, Expo Web) e sincroniza qrVerificationKey no login", async () => {
    expect(
      resolveDefaultApiBaseUrl({
        envUrl: "https://meu-app.vercel.app/",
        platformOs: "android",
        isDev: false,
      }),
    ).toBe("https://meu-app.vercel.app");

    expect(
      resolveDefaultApiBaseUrl({
        envUrl: "",
        platformOs: "android",
        hostUri: "192.168.0.81:8081",
        isDev: true,
      }),
    ).toBe("http://192.168.0.81:3000");

    expect(
      resolveDefaultApiBaseUrl({
        envUrl: "",
        platformOs: "web",
        webHostname: "127.0.0.1",
      }),
    ).toBe("http://127.0.0.1:3000");

    expect(
      resolveDefaultApiBaseUrl({
        envUrl: "",
        platformOs: "ios",
        hostUri: null,
        isDev: false,
      }),
    ).toBe(PRODUCTION_DEFAULT_API_URL);

    // Menu oculto de desenvolvedor (override e restauração)
    const withCustom = await saveDeveloperApiUrl("http://192.168.1.50:3000/");
    expect(withCustom.apiBaseUrl).toBe("http://192.168.1.50:3000");
    expect(withCustom.hasCustomApiUrl).toBe(true);

    const restored = await saveDeveloperApiUrl(null);
    expect(restored.hasCustomApiUrl).toBe(false);

    // Sincronização silenciosa de qrVerificationKey após login sem informar URL
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          token: "tok-vercel",
          email: "prof@escola.edu.br",
          qrVerificationKey: "segredo-sincronizado-da-vercel-123456",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const loginRes = await loginTeacher({
      email: "prof@escola.edu.br",
      password: "Senha123",
    });
    expect(loginRes.ok).toBe(true);
    const updated = await loadAppSettings();
    expect(updated.qrHmacSecret).toBe("segredo-sincronizado-da-vercel-123456");
  });
});
