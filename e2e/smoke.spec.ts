import { expect, test } from "@playwright/test";

test("home page renders cleanly with security headers", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  const response = await page.goto("/");
  expect(response).not.toBeNull();
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response?.headers()["x-frame-options"]).toBe("DENY");
  expect(response?.headers()["referrer-policy"]).toBe(
    "strict-origin-when-cross-origin",
  );

  await expect(page).toHaveTitle(/BlogExpo/);
  await expect(
    page.getByRole("heading", {
      name: /publishing built for independent writers and small teams/i,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /start writing/i }),
  ).toHaveAttribute("href", "/sign-up");
  await expect(
    page.getByRole("link", { name: /sign in/i }),
  ).toHaveAttribute("href", "/sign-in");
  await expect(
    page.getByRole("link", { name: /check service health/i }),
  ).toHaveAttribute("href", "/api/health");
  expect(consoleErrors).toEqual([]);
});

test("sign-in and sign-up pages render accessible forms", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page).toHaveTitle(/Sign in/i);
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByLabel(/password/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();

  await page.goto("/sign-up");
  await expect(page).toHaveTitle(/Create account/i);
  await expect(page.getByLabel(/name/i)).toBeVisible();
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByLabel(/password/i)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /create account/i }),
  ).toBeVisible();
});

test("auth recovery and 2FA pages render accessible forms", async ({ page }) => {
  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: /forgot password/i })).toBeVisible();
  await expect(page.getByLabel(/email/i)).toBeVisible();

  await page.goto("/reset-password?token=test");
  await expect(page.getByRole("heading", { name: /reset password/i })).toBeVisible();
  await expect(page.getByLabel(/new password/i)).toBeVisible();

  await page.goto("/verify-email");
  await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();
  await expect(page.getByLabel(/email/i)).toBeVisible();

  await page.goto("/sign-in/two-factor");
  await expect(
    page.getByRole("heading", { name: /two-factor verification/i }),
  ).toBeVisible();
  await expect(page.getByLabel(/authentication code/i)).toBeVisible();
});

test("health endpoint returns structured JSON contract", async ({ request }) => {
  const response = await request.get("/api/health");
  const body = await response.json();

  expect(response.headers()["cache-control"]).toBe("no-store");
  if (process.env.PLAYWRIGHT_EXPECT_DB === "1") {
    expect(response.status()).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.checks).toEqual({ database: "ok" });
  } else {
    expect([200, 503]).toContain(response.status());
    expect(["ok", "degraded"]).toContain(body.status);
    expect(["ok", "unavailable"]).toContain(body.checks?.database);
  }
  expect(typeof body.timestamp).toBe("string");
});
