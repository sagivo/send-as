import { defineConfig } from "@playwright/test";

/**
 * Real extension in real Chromium. One worker, serial: the tests share one browser profile
 * (the extension's vault and settings carry across steps, like a real user's).
 */
export default defineConfig({
  testDir: "tests",
  // `.e2e.ts` (not `.spec.ts`) so the root `bun test` never picks these up.
  testMatch: "**/*.e2e.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
});
