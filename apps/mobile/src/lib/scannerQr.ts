import { decodeAndVerifyQrPayload, type QrExamPayload } from "@mpmv/core";

export type ScannedQrOutcome =
  | { status: "ignored" }
  | { status: "invalid"; reason: string; raw: string }
  | { status: "valid"; payload: QrExamPayload; raw: string };

export function evaluateScannedQr(
  raw: string | undefined,
  previousRaw: string | null,
  secret: string,
): ScannedQrOutcome {
  if (!raw || raw === previousRaw) {
    return { status: "ignored" };
  }
  const decoded = decodeAndVerifyQrPayload(raw, secret);
  if (!decoded.valid) {
    return { status: "invalid", reason: decoded.reason, raw };
  }
  return { status: "valid", payload: decoded.payload, raw };
}
