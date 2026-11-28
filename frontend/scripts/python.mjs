import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const backend = fileURLToPath(new URL("../../backend", import.meta.url));

/** The backend's own Python, wherever this platform puts it. */
export function venvPython() {
  return ["Scripts/python.exe", "bin/python"].map((p) => join(backend, ".venv", p)).find(existsSync);
}
