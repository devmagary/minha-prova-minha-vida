import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const targetSubdir = process.argv[2] || path.join("services", "exam-engine-rs");
const srcCrateDir = path.join(rootDir, "packages", "omr-core-rs");
const destCrateDir = path.join(rootDir, targetSubdir, "vendor", "omr-core-rs");

const srcSrcDir = path.join(srcCrateDir, "src");
const destSrcDir = path.join(destCrateDir, "src");

fs.mkdirSync(destSrcDir, { recursive: true });

// Remove stale .rs files from destination src
for (const entry of fs.readdirSync(destSrcDir)) {
  if (entry.endsWith(".rs")) {
    fs.unlinkSync(path.join(destSrcDir, entry));
  }
}

// Copy Cargo.toml verbatim
fs.copyFileSync(
  path.join(srcCrateDir, "Cargo.toml"),
  path.join(destCrateDir, "Cargo.toml"),
);

// Copy every .rs source file byte-for-byte
const copied = [];
for (const entry of fs.readdirSync(srcSrcDir)) {
  if (entry.endsWith(".rs")) {
    fs.copyFileSync(path.join(srcSrcDir, entry), path.join(destSrcDir, entry));
    copied.push(entry);
  }
}

console.log(
  `[sync-omr-vendor] Sincronizados ${copied.length} arquivos (.rs + Cargo.toml) para ${path.relative(rootDir, destCrateDir)}`,
);
