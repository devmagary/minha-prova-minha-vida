import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const isWin = process.platform === "win32";

const uvicornBin = isWin
  ? path.join(rootDir, "services", "exam-engine", ".venv", "Scripts", "uvicorn.exe")
  : path.join(rootDir, "services", "exam-engine", ".venv", "bin", "uvicorn");

const pnpmBin = isWin
  ? path.join(rootDir, "node_modules", ".bin", "pnpm.cmd")
  : path.join(rootDir, "node_modules", ".bin", "pnpm");

if (!fs.existsSync(uvicornBin)) {
  console.error(`[dev:local] Ambiente Python não encontrado em ${uvicornBin}`);
  process.exit(1);
}

console.log("Iniciando Minha Prova Minha Vida (modo local sem Docker)...");
console.log("- Exam Engine (FastAPI/Typst/OpenCV): http://127.0.0.1:8000");
console.log("- Painel Web (Next.js):                 http://localhost:3000/login");
console.log("- Portal do Aluno:                      http://localhost:3000/resultado");

const engineProc = spawn(
  uvicornBin,
  ["app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload"],
  {
    cwd: path.join(rootDir, "services", "exam-engine"),
    stdio: "inherit",
    env: { ...process.env },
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
