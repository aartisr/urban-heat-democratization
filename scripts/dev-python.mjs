import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const venvPython = path.join(repoRoot, ".venv", "bin", "uvicorn");
const viteBinary = path.join(repoRoot, "web", "node_modules", ".bin", "vite");

if (!fs.existsSync(venvPython)) {
  console.error("Missing .venv/bin/uvicorn. Create the project virtual environment before starting the canonical local API.");
  process.exit(1);
}
if (!fs.existsSync(viteBinary)) {
  console.error("Missing web dependencies. Run npm install before starting the local workspace.");
  process.exit(1);
}

const env = { ...process.env, UHD_RUNTIME_MODE: "local" };
const api = spawn(venvPython, ["api.main:app", "--host", "127.0.0.1", "--port", "8000"], {
  cwd: repoRoot,
  env,
  stdio: "inherit",
});
const web = spawn(viteBinary, ["--host", "0.0.0.0", "--port", "3000", "--strictPort"], {
  cwd: path.join(repoRoot, "web"),
  env,
  stdio: "inherit",
});

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  api.kill("SIGTERM");
  web.kill("SIGTERM");
  setTimeout(() => process.exit(code), 150);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
api.on("error", (error) => {
  console.error(`Unable to start the canonical Python API: ${error.message}`);
  shutdown(1);
});
web.on("error", (error) => {
  console.error(`Unable to start the Vite workspace: ${error.message}`);
  shutdown(1);
});
api.on("exit", (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});
web.on("exit", (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});
