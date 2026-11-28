import { defineConfig, devices } from "@playwright/test";

if (!process.env.FINOVO_E2E_URL || !process.env.FINOVO_E2E_OUTPUT) {
  throw new Error("Start the isolated test servers with npm run test:e2e.");
}

export default defineConfig({
  testDir: "./e2e",
  outputDir: process.env.FINOVO_E2E_OUTPUT,
  reporter: "list",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: process.env.FINOVO_E2E_URL,
  },
});
