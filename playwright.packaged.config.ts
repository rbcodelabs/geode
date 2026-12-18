import { defineConfig } from "@playwright/test";

// Smoke tests against a packaged build (GEODE_PACKAGED_EXE). Deliberately
// separate from playwright.config.ts: no globalSetup reaper (it targets the
// dev e2e's temp dirs) and no dependency on `npm run build` output.
export default defineConfig({
  testDir: "./tests/packaged",
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 120_000,
});
