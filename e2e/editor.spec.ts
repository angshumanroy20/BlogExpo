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
    const badResponses: string[] = [];
    const consoleErrors: string[] = [];
    let currentStep = "init";

    page.on("response", (response) => {
      if (response.status() >= 400) {
        badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`);
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    page.setDefaultTimeout(15_000);

    try {
      // 1. Sign up
      currentStep = "sign-up";
      await page.goto("/sign-up");
      await page.getByLabel(/name/i).fill("E2E Writer");
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill("strong-test-password-123");
      await page.getByRole("button", { name: /create account/i }).click();
      await expect(page).toHaveURL(/\/dashboard/);

      // 2. Create site
      currentStep = "create-site";
      await page.getByRole("textbox", { name: /site name/i }).fill("E2E Blog");
      await page.getByRole("textbox", { name: /subdomain slug/i }).fill(siteSlug);
      await page.getByRole("button", { name: /create site/i }).click();
      await expect(page).toHaveURL(/\/dashboard\/sites\/[0-9a-f-]+$/);

      // 3. Write initial draft
      currentStep = "create-draft";
      await page.getByRole("link", { name: /new post/i }).click();
      await expect(page).toHaveURL(/\/posts\/new$/);
      const titleInput = page.getByRole("textbox", { name: /post title/i });
      await titleInput.fill("First E2E Post");
      const editor = page
        .getByLabel(/post body editor/i)
        .filter({ visible: true });
      await editor.click();
      await page.keyboard.type("Initial paragraph written in Tiptap.");
      await page.getByRole("button", { name: /create draft/i }).click();
      await expect(page).toHaveURL(/\/posts\/[0-9a-f-]+$/);

      // 4. Edit and verify autosave status + reload persistence
      // Wait for the new edit-mode route (Next.js cacheComponents keeps /posts/new hidden in <Activity>).
      currentStep = "autosave";
      await expect(
        page.getByRole("button", { name: /^save$/i }),
      ).toBeVisible();
      await titleInput.fill("Updated E2E Post");
      await editor.click();
      await page.keyboard.type(" Autosaved follow-up text.");
      await expect(
        page.getByTestId("save-status").filter({ visible: true }),
      ).toContainText(/^Saved\b/, {
        timeout: 10_000,
      });
      await page.reload();
      await expect(titleInput).toHaveValue("Updated E2E Post");

      // 5. Save settings (tags & SEO) and publish
      currentStep = "settings-tags-publish";
      await page.getByRole("button", { name: /^settings$/i }).click();
      await page
        .getByRole("textbox", { name: /tags/i })
        .fill("nextjs, playwright");
      await page.getByRole("button", { name: /^apply$/i }).click();
      await expect(
        page.getByText("nextjs").filter({ visible: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: /^publish$/i }).click();
      await expect(
        page.getByText("published", { exact: true }).filter({ visible: true }),
      ).toBeVisible();

      // 6. Open revision history and restore v1 ("First E2E Post")
      currentStep = "restore-v1";
      await page
        .getByRole("complementary", {
          name: "Post settings and revision history",
        })
        .getByRole("button", { name: /^history$/i })
        .click();
      await expect(
        page.getByRole("button", { name: /restore v1/i }),
      ).toBeVisible();
      await page.getByRole("button", { name: /restore v1/i }).click();
      await expect(titleInput).toHaveValue("First E2E Post");

      // 7. Open AI writing assistant tab and verify approval-gated UI renders safely
      currentStep = "ai-panel-preview-only";
      await page
        .getByRole("complementary", {
          name: "Post settings and revision history",
        })
        .getByRole("button", { name: /^AI$/i })
        .click();
      await expect(
        page.getByText(/suggestions are preview-only/i),
      ).toBeVisible();
      await expect(page.getByTestId("ai-quota-summary")).toBeVisible();
      await expect(
        page.getByRole("button", { name: /generate suggestion/i }),
      ).toBeDisabled();
      await expect(titleInput).toHaveValue("First E2E Post");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const visibleBody = (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      )
        .replace(/\s+/g, " ")
        .slice(0, 240);
      throw new Error(
        `Editor E2E failed at step="${currentStep}" url="${page.url()}" badResponses=[${badResponses.join("; ")}] consoleErrors=[${consoleErrors.join("; ")}] visibleBody="${visibleBody}": ${detail}`,
      );
    }
  });
});

test("sign-in page renders cleanly on a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sign-in");
  await expect(
    page.getByRole("heading", { name: /sign in to blogexpo/i }),
  ).toBeVisible();
});
