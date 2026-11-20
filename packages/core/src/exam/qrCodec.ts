import { z } from "zod";
import type { AnswerKeyQuestion } from "../grading/evaluator";
import type { TFScoringMode } from "../schemas/question";

export const QrQuestionCompactSchema = z.object({
  o: z.number().int().positive(),
  t: z.enum(["mc", "tf", "open"]),
  pc: z.number().int().nonnegative(), // points in cents
  k: z.union([z.number().int().nonnegative(), z.array(z.union([z.literal(0), z.literal(1)])), z.null()]),
  n: z.number().int().nonnegative().default(5),
});

export const QrExamPayloadSchema = z.object({
  v: z.literal(1),
  jc: z.string().min(1),
  vi: z.number().int().nonnegative(),
  vc: z.string().min(1),
  st: z
    .object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
    })
    .optional(),
  tfm: z.enum(["p", "a"]),
  q: z.array(QrQuestionCompactSchema),
});

export type QrExamPayload = z.infer<typeof QrExamPayloadSchema>;

// Pure-JS UTF-8 + Base64URL + SHA-256 + HMAC-SHA256 for Node, Browser, and Expo Hermes
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8ToBytes(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder().decode(bytes);
  }
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++] ?? 0;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if (b0 < 0xe0) {
      const b1 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if (b0 < 0xf0) {
      const b1 = bytes[i++] ?? 0;
      const b2 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else {
      const b1 = bytes[i++] ?? 0;
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      const cp = (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function base64UrlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    const b2 = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(n >> 18) & 63];
    out += B64_ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_ALPHABET[n & 63];
  }
  return out;
}

function base64UrlDecode(str: string): Uint8Array | null {
  const clean = str.replace(/=+$/, "");
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(clean[i] ?? "");
    const c1 = B64_ALPHABET.indexOf(clean[i + 1] ?? "");
    const c2 = i + 2 < clean.length ? B64_ALPHABET.indexOf(clean[i + 2] ?? "") : -1;
    const c3 = i + 3 < clean.length ? B64_ALPHABET.indexOf(clean[i + 3] ?? "") : -1;
    if (c0 < 0 || c1 < 0) return null;
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) {
      out.push(((c1 & 0x0f) << 4) | (c2 >> 2));
      if (c3 >= 0) {
        out.push(((c2 & 0x03) << 6) | c3);
      }
    }
  }
  return new Uint8Array(out);
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }

    let a = H[0]!, b = H[1]!, c = H[2]!, d = H[3]!;
    let e = H[4]!, f = H[5]!, g = H[6]!, h = H[7]!;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i]! + w[i]!) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H[0] = (H[0]! + a) | 0;
    H[1] = (H[1]! + b) | 0;
    H[2] = (H[2]! + c) | 0;
    H[3] = (H[3]! + d) | 0;
    H[4] = (H[4]! + e) | 0;
    H[5] = (H[5]! + f) | 0;
    H[6] = (H[6]! + g) | 0;
    H[7] = (H[7]! + h) | 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) {
    outView.setUint32(i * 4, H[i]!, false);
  }
  return out;
}

export function hmacSha256Hex(keyStr: string, msgStr: string): string {
  const blockSize = 64;
  let key = utf8ToBytes(keyStr);
  if (key.length > blockSize) {
    key = sha256Bytes(key);
  }
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(key);

  const ipad = new Uint8Array(blockSize);
  const opad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i++) {
    ipad[i] = paddedKey[i]! ^ 0x36;
    opad[i] = paddedKey[i]! ^ 0x5c;
  }

  const msg = utf8ToBytes(msgStr);
  const inner = new Uint8Array(blockSize + msg.length);
  inner.set(ipad);
  inner.set(msg, blockSize);
  const innerHash = sha256Bytes(inner);

  const outer = new Uint8Array(blockSize + 32);
  outer.set(opad);
  outer.set(innerHash, blockSize);
  const mac = sha256Bytes(outer);

  return Array.from(mac)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function buildQrPayloadFromKey(params: {
  jobCode: string;
  variationIndex: number;
  tfScoringMode: TFScoringMode;
  answerKey: AnswerKeyQuestion[];
  optionCountsByOrder: Record<number, number>;
  student?: { id: string; code: string; name: string };
}): QrExamPayload {
  return {
    v: 1,
    jc: params.jobCode,
    vi: params.variationIndex,
    vc: `${params.jobCode}.${params.variationIndex}`,
    ...(params.student ? { st: params.student } : {}),
    tfm: params.tfScoringMode === "all_or_nothing" ? "a" : "p",
    q: params.answerKey.map((item) => ({
      o: item.order,
      t: item.type,
      pc: Math.round(item.points * 100),
      n: params.optionCountsByOrder[item.order] ?? (item.type === "tf" ? (item.tfKey?.length ?? 0) : 5),
      k:
        item.type === "mc"
          ? (item.correctIndex ?? 0)
          : item.type === "tf"
            ? (item.tfKey ?? []).map((b) => (b ? 1 : 0))
            : null,
    })),
  };
}

const QR_PREFIX = "MPMV1:";

export function encodeSignedQrPayload(payload: QrExamPayload, secret: string): string {
  const validated = QrExamPayloadSchema.parse(payload);
  const json = JSON.stringify(validated);
  const body = base64UrlEncode(utf8ToBytes(json));
  const sig = hmacSha256Hex(secret, body).slice(0, 24);
  return `${QR_PREFIX}${body}.${sig}`;
}

export function decodeAndVerifyQrPayload(
  raw: string,
  secret: string,
): { valid: true; payload: QrExamPayload } | { valid: false; reason: string } {
  if (!raw.startsWith(QR_PREFIX)) {
    return { valid: false, reason: "invalid_prefix" };
  }
  const rest = raw.slice(QR_PREFIX.length);
  const dotIdx = rest.lastIndexOf(".");
  if (dotIdx <= 0) {
    return { valid: false, reason: "malformed_token" };
  }
  const body = rest.slice(0, dotIdx);
  const sig = rest.slice(dotIdx + 1);
  const expectedSig = hmacSha256Hex(secret, body).slice(0, 24);

  if (!constantTimeEquals(sig, expectedSig)) {
    return { valid: false, reason: "invalid_signature" };
  }

  const decodedBytes = base64UrlDecode(body);
  if (!decodedBytes) {
    return { valid: false, reason: "invalid_base64" };
  }

  try {
    const parsedJson = JSON.parse(bytesToUtf8(decodedBytes));
    const parsed = QrExamPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return { valid: false, reason: "invalid_schema" };
    }
    return { valid: true, payload: parsed.data };
  } catch {
    return { valid: false, reason: "invalid_json" };
  }
}
