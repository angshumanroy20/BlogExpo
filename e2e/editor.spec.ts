import { expect, test } from "@playwright/test";

test.describe("editor full lifecycle (requires PostgreSQL)", () => {
  test.skip(
    !process.env.PLAYWRIGHT_EXPECT_DB,
    "Set PLAYWRIGHT_EXPECT_DB=1 with a migrated PostgreSQL database to run full editor E2E.",
  );

  test("write, autosave, publish, and restore revision", async ({ page }) => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const email = `writer-${suffix}@example.test`;
    const siteSlug = `e2e-${suffix}`;

    // 1. Sign up
    await page.goto("/sign-up");
    await page.getByLabel(/name/i).fill("E2E Writer");
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/password/i).fill("strong-test-password-123");
    await page.getByRole("button", { name: /create account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 2. Create site
    await page.getByLabel(/site name/i).fill("E2E Blog");
    await page.getByLabel(/subdomain slug/i).fill(siteSlug);
    await page.getByRole("button", { name: /create site/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/sites\/[0-9a-f-]+$/);

    // 3. Write initial draft
    await page.getByRole("link", { name: /new post/i }).click();
    await expect(page).toHaveURL(/\/posts\/new$/);
    await page.getByLabel(/post title/i).fill("First E2E Post");
    const editor = page.getByLabel(/post body editor/i);
    await editor.click();
    await page.keyboard.type("Initial paragraph written in Tiptap.");
    await page.getByRole("button", { name: /create draft/i }).click();
    await expect(page).toHaveURL(/\/posts\/[0-9a-f-]+$/);

    // 4. Edit and verify autosave status + reload persistence
    await page.getByLabel(/post title/i).fill("Updated E2E Post");
    await editor.click();
    await page.keyboard.type(" Autosaved follow-up text.");
    await expect(page.getByTestId("save-status")).toContainText(/saved/i, {
      timeout: 10_000,
    });
    await page.reload();
    await expect(page.getByLabel(/post title/i)).toHaveValue("Updated E2E Post");

    // 5. Save settings (tags & SEO) and publish
    await page.getByRole("button", { name: /^settings$/i }).click();
    await page.getByLabel(/tags/i).fill("nextjs, playwright");
    await page.getByRole("button", { name: /^apply$/i }).click();
    await expect(page.getByText("nextjs")).toBeVisible();
    await page.getByRole("button", { name: /^publish$/i }).click();
    await expect(page.getByText("published", { exact: true })).toBeVisible();

    // 6. Open revision history and restore v1 ("First E2E Post")
    await page
      .getByLabel("Post settings and revision history")
      .getByRole("button", { name: /^history$/i })
      .click();
    await expect(
      page.getByRole("button", { name: /restore v1/i }),
    ).toBeVisible();
    await page.getByRole("button", { name: /restore v1/i }).click();
    await expect(page.getByLabel(/post title/i)).toHaveValue("First E2E Post");
  });
});

test("sign-in page renders cleanly on a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sign-in");
  await expect(
    page.getByRole("heading", { name: /sign in to blogexpo/i }),
  ).toBeVisible();
});
