import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const LOCAL_UPLOADS_DIR = path.join(process.cwd(), ".local-storage", "uploads");

export type MediaBucket = "question-images" | "omr-scans" | "exam-pdfs";

export async function persistMediaAsset(params: {
  bucket: MediaBucket;
  dataUriOrBase64: string;
  extension?: string;
}): Promise<{ storageKey: string; publicPath: string | null }> {
  const raw = params.dataUriOrBase64;
  let ext = params.extension || "jpg";
  let b64 = raw;

  if (raw.startsWith("data:")) {
    const [hdr, body] = raw.split(",", 2);
    b64 = body || "";
    if (hdr?.includes("png")) ext = "png";
    else if (hdr?.includes("webp")) ext = "webp";
    else if (hdr?.includes("svg")) ext = "svg";
    else if (hdr?.includes("pdf")) ext = "pdf";
  }

  const fileName = `${params.bucket}-${crypto.randomUUID()}.${ext}`;
  const buffer = Buffer.from(b64, "base64");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (supabaseUrl && serviceRole && process.env.LOCAL_DEV_MODE !== "true") {
    try {
      const client = createClient(supabaseUrl, serviceRole);
      const contentType =
        ext === "png"
          ? "image/png"
          : ext === "webp"
            ? "image/webp"
            : ext === "svg"
              ? "image/svg+xml"
              : ext === "pdf"
                ? "application/pdf"
                : "image/jpeg";
      const { error } = await client.storage
        .from(params.bucket)
        .upload(fileName, buffer, { contentType, upsert: false });
      if (!error) {
        return { storageKey: `${params.bucket}/${fileName}`, publicPath: null };
      }
    } catch {
      // Fallback para disco local se Storage nao estiver acessivel
    }
  }

  if (!fs.existsSync(LOCAL_UPLOADS_DIR)) {
    fs.mkdirSync(LOCAL_UPLOADS_DIR, { recursive: true });
  }
  fs.writeFileSync(path.join(LOCAL_UPLOADS_DIR, fileName), buffer);
  return {
    storageKey: fileName,
    publicPath: `/api/uploads/${encodeURIComponent(fileName)}`,
  };
}

export function readLocalUploadFile(fileName: string): { buffer: Buffer; contentType: string } | null {
  const safe = path.basename(fileName);
  const fullPath = path.join(LOCAL_UPLOADS_DIR, safe);
  if (!fs.existsSync(fullPath)) return null;
  const ext = path.extname(safe).toLowerCase();
  const contentType =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".svg"
          ? "image/svg+xml"
          : ext === ".pdf"
            ? "application/pdf"
            : "image/jpeg";
  return { buffer: fs.readFileSync(fullPath), contentType };
}
