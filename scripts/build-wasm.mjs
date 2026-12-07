import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const rootDir = process.cwd();
const crateDir = path.join(rootDir, "packages", "omr-core-rs");
const outDir = path.join(rootDir, "apps", "web", "public", "wasm");

fs.mkdirSync(outDir, { recursive: true });

console.log("[build:wasm] Compilando packages/omr-core-rs via wasm-pack...");
execFileSync(
  "wasm-pack",
  [
    "build",
    crateDir,
    "--target",
    "web",
    "--release",
    "--out-dir",
    outDir,
    "--",
    "--features",
    "wasm",
  ],
  {
    cwd: rootDir,
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_HTTP_CAINFO: process.env.CARGO_HTTP_CAINFO || process.env.SSL_CERT_FILE || "",
      CARGO_HTTP_CHECK_REVOKE: "false",
    },
  },
);

// Remove .gitignore gerado pelo wasm-pack para permitir versionamento do artefato na Vercel Free
const generatedGitignore = path.join(outDir, ".gitignore");
if (fs.existsSync(generatedGitignore)) {
  fs.unlinkSync(generatedGitignore);
}

const wasmFile = path.join(outDir, "omr_core_rs_bg.wasm");
if (!fs.existsSync(wasmFile)) {
  throw new Error(`[build:wasm] Artefato WASM ausente em ${wasmFile}`);
}

const rawBytes = fs.readFileSync(wasmFile);
const gzBytes = zlib.gzipSync(rawBytes, { level: 9 });
const sha256 = crypto.createHash("sha256").update(rawBytes).digest("hex");

const rawLimit = 2.5 * 1024 * 1024;
const gzLimit = 1.0 * 1024 * 1024;

if (rawBytes.length > rawLimit) {
  throw new Error(
    `[build:wasm] Tamanho bruto (${(rawBytes.length / (1024 * 1024)).toFixed(2)} MB) excede limite de 2.5 MB`,
  );
}
if (gzBytes.length > gzLimit) {
  throw new Error(
    `[build:wasm] Tamanho gzip (${(gzBytes.length / (1024 * 1024)).toFixed(2)} MB) excede limite de 1.0 MB`,
  );
}

const manifest = {
  crate: "omr-core-rs",
  target: "wasm32-unknown-unknown",
  wasmFile: "omr_core_rs_bg.wasm",
  jsFile: "omr_core_rs.js",
  rawBytes: rawBytes.length,
  rawKb: Number((rawBytes.length / 1024).toFixed(2)),
  gzipBytes: gzBytes.length,
  gzipKb: Number((gzBytes.length / 1024).toFixed(2)),
  sha256,
  builtAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf-8");

console.log(
  `[build:wasm] OK: raw=${manifest.rawKb} KB | gzip=${manifest.gzipKb} KB | sha256=${sha256.slice(0, 12)}`,
);
