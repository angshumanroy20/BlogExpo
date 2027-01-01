import { defineConfig, devices } from "@playwright/test";

const baseURL =
  process.env.POST_DEPLOY_BASE_URL ??
  process.env.PLAYWRIGHT_BASE_URL ??
  "https://blogexpo.vercel.app";

const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();

const extraHTTPHeaders: Record<string, string> = bypassSecret
  ? {
      "x-vercel-protection-bypass": bypassSecret,
      "x-vercel-set-bypass-cookie": "true",
    }
  : {};

export default defineConfig({
  testDir: "./e2e",
  testMatch: "post-deploy-smoke.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    extraHTTPHeaders,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
