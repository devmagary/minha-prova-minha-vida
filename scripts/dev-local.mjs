import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const isWin = process.platform === "win32";
const engineManifest = path.join(rootDir, "services", "exam-engine", "Cargo.toml");

const pnpmBin = isWin
  ? path.join(rootDir, "node_modules", ".bin", "pnpm.cmd")
  : path.join(rootDir, "node_modules", ".bin", "pnpm");

if (!fs.existsSync(engineManifest)) {
  console.error(`[dev:local] Manifesto Rust não encontrado em ${engineManifest}`);
  process.exit(1);
}

console.log("Iniciando Minha Prova Minha Vida (modo local sem Docker)...");
console.log("- Exam Engine (Rust / Axum / Typst / omr-core-rs): http://127.0.0.1:8000");
console.log("- Painel Web (Next.js PWA):                        http://localhost:3000/login");
console.log("- Portal do Aluno:                                 http://localhost:3000/resultado");

const engineProc = spawn(
  "cargo",
  ["run", "--manifest-path", engineManifest, "--release"],
  {
    cwd: rootDir,
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: process.env.PORT || "8000",
    },
  },
);

const webProc = spawn(pnpmBin, ["--filter", "@mpmv/web", "dev"], {
  cwd: rootDir,
  stdio: "inherit",
  shell: isWin,
  env: {
    ...process.env,
    LOCAL_DEV_MODE: process.env.LOCAL_DEV_MODE || "true",
    EXAM_ENGINE_URL: process.env.EXAM_ENGINE_URL || "http://127.0.0.1:8000",
  },
});

function shutdown(signal) {
  console.log(`\nEncerrando serviços locais (${signal})...`);
  if (!engineProc.killed) engineProc.kill("SIGTERM");
  if (!webProc.killed) webProc.kill("SIGTERM");
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

engineProc.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`[dev:local] exam-engine encerrou com código ${code}`);
  }
});

webProc.on("exit", (code) => {
  if (!engineProc.killed) engineProc.kill("SIGTERM");
  process.exit(code ?? 0);
});
