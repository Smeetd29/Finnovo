import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { startFakeOllama } from "./fake-ollama.mjs";
import { backend, venvPython } from "./python.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const windows = process.platform === "win32";
const python = venvPython();
if (!python) throw new Error("Run npm run setup before browser tests.");

const tempRoot = realpathSync(tmpdir());
const temp = mkdtempSync(join(tempRoot, "finovo-e2e-"));
const children = [];
let fake, interrupted = false;

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

function launch(program, args, extra) {
  const child = spawn(program, args, { ...extra, stdio: "inherit", windowsHide: true, detached: !windows });
  children.push(child);
  return child;
}

function stopChildren() {
  for (const child of [...children].reverse()) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
    if (windows) {
      spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } else {
      try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
    }
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { interrupted = true; stopChildren(); });
}

async function waitForServer(url, servers) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && !interrupted) {
    if (servers.some((child) => child.exitCode !== null || child.signalCode !== null)) break;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok) {
        await response.body.cancel();
        return;
      }
      await response.body.cancel();
    } catch {}
    await setTimeout(250);
  }
  throw new Error("The browser test servers did not become ready.");
}

try {
  const frontend = join(temp, "web");
  mkdirSync(frontend);
  // Next writes build artifacts and generated types. Give it a disposable project without local environment files.
  for (const entry of ["app", "components", "lib", "next.config.ts", "package.json", "package-lock.json", "postcss.config.mjs", "tailwind.config.ts", "tsconfig.json"]) {
    cpSync(join(root, entry), join(frontend, entry), { recursive: true });
  }
  symlinkSync(join(root, "node_modules"), join(frontend, "node_modules"), windows ? "junction" : "dir");

  fake = await startFakeOllama();
  const apiPort = await freePort();
  let webPort = await freePort();
  while (webPort === apiPort) webPort = await freePort();
  const webUrl = `http://127.0.0.1:${webPort}`;
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const dbPath = join(temp, "books.sqlite3").replaceAll("\\", "/");
  const env = {
    ...process.env,
    DATABASE_URL: `sqlite:///${dbPath}`,
    DJANGO_MEDIA_ROOT: join(temp, "receipts"),
    DJANGO_DEBUG: "true",
    DJANGO_SECRET_KEY: randomBytes(48).toString("hex"),
    DJANGO_ALLOWED_HOSTS: "127.0.0.1,localhost",
    ALLOW_DEMO_ACCOUNTS: "true",
    WEB_ORIGINS: webUrl,
    LLM_PROVIDER: "ollama",
    OLLAMA_URL: fake.url,
    OLLAMA_MODEL: "test-guided:1.5b",
    // Public market feeds fall back to sample data during an offline test.
    HTTP_PROXY: fake.url,
    HTTPS_PROXY: fake.url,
    NO_PROXY: "127.0.0.1",
  };
  const migration = launch(python, ["manage.py", "migrate", "--noinput", "--verbosity", "0"], { cwd: backend, env });
  if ((await once(migration, "exit"))[0] !== 0) throw new Error("Could not migrate the temporary database.");
  const next = join(frontend, "node_modules", "next", "dist", "bin", "next");
  const webOptions = { cwd: frontend, env: { ...process.env, DJANGO_URL: apiUrl, NEXT_TELEMETRY_DISABLED: "1" } };
  const build = launch(process.execPath, [next, "build", "--webpack"], webOptions);
  if ((await once(build, "exit"))[0] !== 0) throw new Error("Could not build the temporary frontend.");

  const api = launch(python, ["manage.py", "runserver", `127.0.0.1:${apiPort}`, "--noreload"], { cwd: backend, env });
  await waitForServer(`${apiUrl}/api/health`, [api]);
  const web = launch(process.execPath, [
    next, "start", "--hostname", "127.0.0.1", "--port", String(webPort),
  ], webOptions);
  await waitForServer(`${webUrl}/api/auth/session`, [web, api]);

  const tests = launch(process.execPath, [
    join(root, "node_modules", "@playwright", "test", "cli.js"), "test", ...process.argv.slice(2),
  ], {
    cwd: root,
    env: { ...process.env, FINOVO_E2E_URL: webUrl, FINOVO_E2E_OUTPUT: join(temp, "test-results") },
  });
  process.exitCode = (await once(tests, "exit"))[0] ?? 1;
} finally {
  stopChildren();
  if (fake) {
    fake.server.closeAllConnections();
    await new Promise((resolve) => fake.server.close(resolve));
  }
  if (dirname(temp) !== tempRoot || !basename(temp).startsWith("finovo-e2e-")) throw new Error("Unexpected test directory.");
  rmSync(temp, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
}
