import { getAllowedTeacherEmail } from "./auth";
import { checkAndIncrementQuota } from "./store";

export type WatermarkMode = "none" | "hourly_educational" | "demo";

export function resolveWatermarkForTeacher(email: string): {
  watermarkMode: WatermarkMode;
  watermarkLabel?: string;
} {
  const forced = (process.env.EXAM_WATERMARK_MODE || "").trim();
  if (forced === "hourly_educational" || forced === "demo") {
    return { watermarkMode: forced };
  }
  if (forced === "none") {
    return { watermarkMode: "none" };
  }

  // Conta principal verificada do proprietario nao recebe marca d'agua por padrao;
  // contas externas em modo aberto gratuito recebem selo educacional horario anti-uso comercial.
  if (email.trim().toLowerCase() === getAllowedTeacherEmail()) {
    return { watermarkMode: "none" };
  }
  return { watermarkMode: "hourly_educational" };
}

export async function enforceFreeTierQuota(
  email: string,
  kind: "pdf" | "omr",
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number; message: string }> {
  const hourlyLimit =
    kind === "pdf"
      ? Number(process.env.FREE_TIER_PDF_HOURLY_LIMIT || "30")
      : Number(process.env.FREE_TIER_OMR_HOURLY_LIMIT || "120");
  const dailyLimit =
    kind === "pdf"
      ? Number(process.env.FREE_TIER_PDF_DAILY_LIMIT || "120")
      : Number(process.env.FREE_TIER_OMR_DAILY_LIMIT || "400");

  return checkAndIncrementQuota({
    ownerEmail: email,
    kind,
    hourlyLimit,
    dailyLimit,
  });
}
