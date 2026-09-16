// One-time backend setup: virtual environment, packages, database.
import { spawnSync } from "node:child_process";

import { backend, venvPython } from "./python.mjs";

function run(command, args) {
  const { status, error } = spawnSync(command, args, { cwd: backend, stdio: "inherit" });
  if (error) return false;
  if (status) process.exit(status);
  return true;
}

if (!venvPython()) {
  const found = ["python", "python3"].some((name) => run(name, ["-m", "venv", ".venv"]));
  if (!found) {
    console.error("Python 3.12 or newer is needed. Install it from https://www.python.org/downloads/");
    process.exit(1);
  }
}
const python = venvPython();
run(python, ["-m", "pip", "install", "-q", "-r", "requirements.txt"]);
run(python, ["manage.py", "migrate"]);
console.log("\nReady. Start both servers with: npm run dev");
