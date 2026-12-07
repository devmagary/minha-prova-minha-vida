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

const QR_PREFIX_V1 = "MPMV1:";
const QR_PREFIX_V2 = "MPMV2:";

function encodeMetaField(value: string): string {
  return encodeURIComponent(value).replace(/\./g, "%2E");
}

function decodeMetaField(value: string): string {
  return decodeURIComponent(value);
}

function mostFrequentInt(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const counts = new Map<number, number>();
  let bestVal = values[0]!;
  let bestCount = 0;
  for (const v of values) {
    const next = (counts.get(v) ?? 0) + 1;
    counts.set(v, next);
    if (next > bestCount) {
      bestCount = next;
      bestVal = v;
    }
  }
  return bestVal;
}

function encodeMpmv2Body(validated: QrExamPayload): string {
  const mcCounts = validated.q.filter((q) => q.t === "mc").map((q) => q.n);
  const dn = mostFrequentInt(mcCounts, 5);
  const dp = mostFrequentInt(
    validated.q.map((q) => q.pc),
    100,
  );
  const vcPart = validated.vc === `${validated.jc}.${validated.vi}` ? "" : encodeMetaField(validated.vc);
  const metaParts = [
    encodeMetaField(validated.jc),
    String(validated.vi),
    vcPart,
    validated.tfm,
    String(dn),
    String(dp),
  ];
  if (validated.st) {
    metaParts.push(
      encodeMetaField(validated.st.id),
      encodeMetaField(validated.st.code),
      encodeMetaField(validated.st.name),
    );
  }

  let nextOrder = 1;
  let qStream = "";
  for (const item of validated.q) {
    const orderMatches = item.o === nextOrder;
    const oSuffix = orderMatches ? "" : `:${item.o}`;

    if (
      orderMatches &&
      item.t === "mc" &&
      item.n === dn &&
      item.pc === dp &&
      (item.k === null || (typeof item.k === "number" && Number.isInteger(item.k) && item.k >= 0 && item.k <= 7))
    ) {
      qStream += item.k === null ? "_" : String(item.k);
      nextOrder += 1;
      continue;
    }

    if (item.t === "mc") {
      const nPart = item.n === dn ? "" : String(item.n);
      const pcPart = item.pc === dp ? "" : String(item.pc);
      const kPart = item.k === null || Array.isArray(item.k) ? "" : String(item.k);
      qStream += `(m:${nPart}:${pcPart}:${kPart}${oSuffix})`;
    } else if (item.t === "tf") {
      const bitsArr = Array.isArray(item.k) ? item.k : Array.from({ length: item.n }, () => 0);
      const bits = bitsArr.map((b) => (b === 1 ? "1" : "0")).join("");
      const pcPart = item.pc === dp ? "" : String(item.pc);
      if (bits.length === item.n) {
        if (pcPart === "" && oSuffix === "") {
          qStream += `(t:${bits})`;
        } else {
          qStream += `(t:${bits}:${pcPart}${oSuffix})`;
        }
      } else {
        // Fallback raro caso n != bits.length: guarda n explicito como 4o campo apos order
        qStream += `(t:${bits}:${pcPart}:${item.o}:${item.n})`;
      }
    } else {
      const pcPart = item.pc === dp ? "" : String(item.pc);
      if (pcPart === "" && oSuffix === "") {
        qStream += "(d)";
      } else {
        qStream += `(d:${pcPart}${oSuffix})`;
      }
    }
    nextOrder = item.o + 1;
  }

  return `${metaParts.join(";")}|${qStream}`;
}

function decodeMpmv2Body(body: string): QrExamPayload | null {
  const pipeIdx = body.indexOf("|");
  if (pipeIdx <= 0) return null;
  const metaStr = body.slice(0, pipeIdx);
  const qStream = body.slice(pipeIdx + 1);
  const metaParts = metaStr.split(";");
  if (metaParts.length !== 6 && metaParts.length !== 9) return null;

  const jc = decodeMetaField(metaParts[0]!);
  const vi = Number(metaParts[1]!);
  if (!Number.isInteger(vi) || vi < 0) return null;
  const vcRaw = metaParts[2]!;
  const vc = vcRaw === "" ? `${jc}.${vi}` : decodeMetaField(vcRaw);
  const tfm = metaParts[3]!;
  if (tfm !== "p" && tfm !== "a") return null;
  const dn = Number(metaParts[4]!);
  const dp = Number(metaParts[5]!);
  if (!Number.isInteger(dn) || dn < 0 || !Number.isInteger(dp) || dp < 0) return null;

  const st =
    metaParts.length === 9
      ? {
          id: decodeMetaField(metaParts[6]!),
          code: decodeMetaField(metaParts[7]!),
          name: decodeMetaField(metaParts[8]!),
        }
      : undefined;

  const q: QrExamPayload["q"] = [];
  let nextOrder = 1;
  let i = 0;
  while (i < qStream.length) {
    const ch = qStream[i]!;
    if (ch >= "0" && ch <= "7") {
      q.push({ o: nextOrder, t: "mc", pc: dp, k: Number(ch), n: dn });
      nextOrder += 1;
      i += 1;
      continue;
    }
    if (ch === "_") {
      q.push({ o: nextOrder, t: "mc", pc: dp, k: null, n: dn });
      nextOrder += 1;
      i += 1;
      continue;
    }
    if (ch === "(") {
      const closeIdx = qStream.indexOf(")", i + 1);
      if (closeIdx < 0) return null;
      const inner = qStream.slice(i + 1, closeIdx);
      i = closeIdx + 1;

      if (inner === "d") {
        q.push({ o: nextOrder, t: "open", pc: dp, k: null, n: 0 });
        nextOrder += 1;
        continue;
      }
      if (inner.startsWith("d:")) {
        const parts = inner.slice(2).split(":");
        if (parts.length < 1 || parts.length > 2) return null;
        const pc = parts[0] ? Number(parts[0]) : dp;
        const o = parts[1] ? Number(parts[1]) : nextOrder;
        if (!Number.isInteger(pc) || pc < 0 || !Number.isInteger(o) || o <= 0) return null;
        q.push({ o, t: "open", pc, k: null, n: 0 });
        nextOrder = o + 1;
        continue;
      }
      if (inner.startsWith("m:")) {
        const parts = inner.slice(2).split(":");
        if (parts.length < 3 || parts.length > 4) return null;
        const n = parts[0] ? Number(parts[0]) : dn;
        const pc = parts[1] ? Number(parts[1]) : dp;
        const k = parts[2] ? Number(parts[2]) : null;
        const o = parts[3] ? Number(parts[3]) : nextOrder;
        if (
          !Number.isInteger(n) ||
          n < 0 ||
          !Number.isInteger(pc) ||
          pc < 0 ||
          !Number.isInteger(o) ||
          o <= 0 ||
          (k !== null && (!Number.isInteger(k) || k < 0))
        ) {
          return null;
        }
        q.push({ o, t: "mc", pc, k, n });
        nextOrder = o + 1;
        continue;
      }
      if (inner.startsWith("t:")) {
        const parts = inner.slice(2).split(":");
        if (parts.length < 1 || parts.length > 4) return null;
        const bits = parts[0] ?? "";
        const kArr: Array<0 | 1> = [];
        for (const b of bits) {
          if (b === "1") kArr.push(1);
          else if (b === "0") kArr.push(0);
          else return null;
        }
        const pc = parts[1] ? Number(parts[1]) : dp;
        const o = parts[2] ? Number(parts[2]) : nextOrder;
        const explicitN = parts[3] ? Number(parts[3]) : kArr.length;
        if (
          !Number.isInteger(pc) ||
          pc < 0 ||
          !Number.isInteger(o) ||
          o <= 0 ||
          !Number.isInteger(explicitN) ||
          explicitN < 0
        ) {
          return null;
        }
        q.push({ o, t: "tf", pc, k: kArr, n: explicitN });
        nextOrder = o + 1;
        continue;
      }
      return null;
    }
    return null;
  }

  return {
    v: 1,
    jc,
    vi,
    vc,
    ...(st ? { st } : {}),
    tfm,
    q,
  };
}

export function encodeSignedQrPayloadV1(payload: QrExamPayload, secret: string): string {
  const validated = QrExamPayloadSchema.parse(payload);
  const json = JSON.stringify(validated);
  const body = base64UrlEncode(utf8ToBytes(json));
  const sig = hmacSha256Hex(secret, body).slice(0, 24);
  return `${QR_PREFIX_V1}${body}.${sig}`;
}

export function encodeSignedQrPayload(payload: QrExamPayload, secret: string): string {
  const validated = QrExamPayloadSchema.parse(payload);
  const body = encodeMpmv2Body(validated);
  const sig = hmacSha256Hex(secret, body).slice(0, 24);
  return `${QR_PREFIX_V2}${body}.${sig}`;
}

export function decodeAndVerifyQrPayload(
  raw: string,
  secret: string,
): { valid: true; payload: QrExamPayload } | { valid: false; reason: string } {
  const isV2 = raw.startsWith(QR_PREFIX_V2);
  const isV1 = raw.startsWith(QR_PREFIX_V1);
  if (!isV1 && !isV2) {
    return { valid: false, reason: "invalid_prefix" };
  }
  const rest = raw.slice(isV2 ? QR_PREFIX_V2.length : QR_PREFIX_V1.length);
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

  if (isV2) {
    try {
      const candidate = decodeMpmv2Body(body);
      if (!candidate) {
        return { valid: false, reason: "invalid_payload" };
      }
      const parsed = QrExamPayloadSchema.safeParse(candidate);
      if (!parsed.success) {
        return { valid: false, reason: "invalid_schema" };
      }
      return { valid: true, payload: parsed.data };
    } catch {
      return { valid: false, reason: "invalid_payload" };
    }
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
