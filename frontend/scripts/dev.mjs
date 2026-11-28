// Runs Django and Next.js together. Ctrl+C stops both.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";

import { backend, venvPython } from "./python.mjs";

const python = venvPython();
if (!python) {
  console.error("The backend isn't set up yet. Run: npm run setup");
  process.exit(1);
}
const { status } = spawnSync(python, ["manage.py", "migrate", "-v", "0"], { cwd: backend, stdio: "inherit" });
if (status) process.exit(status);

const target = new URL(process.env.DJANGO_URL ?? "http://127.0.0.1:8000");
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const children = [
  spawn(python, ["manage.py", "runserver", `${target.hostname}:${target.port || 8000}`], { cwd: backend, stdio: "inherit" }),
  spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], { stdio: "inherit" }),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // Django's reloader has a child of its own, so end the whole tree.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGINT");
  }
  process.exitCode = code;
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop());
