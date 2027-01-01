import { expect, test } from "@playwright/test";

const baseURL =
  process.env.POST_DEPLOY_BASE_URL ??
  process.env.PLAYWRIGHT_BASE_URL ??
  "https://blogexpo.vercel.app";

const isHttpsTarget = baseURL.startsWith("https://");
const strictProd = process.env.POST_DEPLOY_EXPECT_STRICT_PROD === "1";
const tenantBaseUrl = process.env.POST_DEPLOY_TENANT_URL?.trim() || "";

test.describe("post-deploy live smoke suite", () => {
  test("health endpoint reports database connectivity with no-store caching", async ({
    request,
  }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");

    const body = (await response.json()) as {
      status?: unknown;
      checks?: { database?: unknown };
      timestamp?: unknown;
    };
    expect(body.status).toBe("ok");
    expect(body.checks?.database).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
  });

  test("landing page renders cleanly with strict CSP and security headers", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });
    page.on("response", (response) => {
      if (response.status() >= 400) {
        failedResponses.push(
          `${response.status()} ${response.request().method()} ${response.url()}`,
        );
      }
    });

    const response = await page.goto("/", { waitUntil: "networkidle" });
    expect(response).not.toBeNull();
    expect(response?.status()).toBe(200);

    const headers = response?.headers() ?? {};
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");

    const csp = headers["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src");
    expect(csp).toContain("frame-src");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");

    if (isHttpsTarget) {
      expect(headers["strict-transport-security"]).toContain("max-age=");
    }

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

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("auth entry, recovery, and 2FA pages render without runtime errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    const signInRes = await page.goto("/sign-in");
    expect(signInRes?.status()).toBe(200);
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();

    const signUpRes = await page.goto("/sign-up");
    expect(signUpRes?.status()).toBe(200);
    await expect(page.getByLabel(/name/i)).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();

    const forgotRes = await page.goto("/forgot-password");
    expect(forgotRes?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: /forgot password/i }),
    ).toBeVisible();

    const verifyRes = await page.goto("/verify-email");
    expect(verifyRes?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: /verify your email/i }),
    ).toBeVisible();

    const twoFactorRes = await page.goto("/sign-in/two-factor");
    expect(twoFactorRes?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: /two-factor verification/i }),
    ).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test("unauthenticated API, CSRF, and cron endpoints fail closed", async ({
    request,
  }) => {
    const sitesRes = await request.get("/api/sites");
    expect(sitesRes.status()).toBe(401);

    const csrfRes = await request.post("/api/sites", {
      headers: {
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      data: {},
    });
    expect(csrfRes.status()).toBe(403);

    const cronRes = await request.post("/api/internal/newsletter/process");
    if (strictProd) {
      expect(cronRes.status()).toBe(401);
    } else {
      expect([401, 503]).toContain(cronRes.status());
    }
  });

  test("unknown route renders safe not-found page without leaking internals", async ({
    page,
  }) => {
    const res = await page.goto("/__blogexpo-smoke-nonexistent-path__");
    expect([200, 404]).toContain(res?.status());

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/postgres(ql)?:\/\//i);
    expect(bodyText).not.toMatch(/ECONNREFUSED|BETTER_AUTH_SECRET|DATABASE_URL/);
    expect(bodyText).toMatch(/not found|404/i);
  });

  test("optional tenant subdomain serves SEO and OG endpoints cleanly", async ({
    request,
  }) => {
    test.skip(
      !tenantBaseUrl,
      "Set POST_DEPLOY_TENANT_URL (e.g., https://demo.yourdomain.com) to smoke-test tenant routing.",
    );

    const normalized = tenantBaseUrl.replace(/\/+$/, "");
    const homeRes = await request.get(`${normalized}/`);
    expect(homeRes.status()).toBe(200);

    const robotsRes = await request.get(`${normalized}/robots.txt`);
    expect(robotsRes.status()).toBe(200);
    expect(await robotsRes.text()).toContain("Sitemap:");

    const sitemapRes = await request.get(`${normalized}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);

    const rssRes = await request.get(`${normalized}/rss.xml`);
    expect(rssRes.status()).toBe(200);
    expect(rssRes.headers()["content-type"]).toContain("application/rss+xml");

    const ogRes = await request.get(`${normalized}/og`);
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()["content-type"]).toContain("image/png");
  });
});
