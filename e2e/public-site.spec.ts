import { expect, test } from "@playwright/test";

const ACME_ORIGIN = "http://acme-notes.localhost:3000";
const DISPATCH_ORIGIN = "http://field-dispatch.localhost:3000";

test.describe("public multi-tenant site (requires seeded PostgreSQL)", () => {
  test.skip(
    !process.env.PLAYWRIGHT_EXPECT_DB,
    "Set PLAYWRIGHT_EXPECT_DB=1 with seeded PostgreSQL to run public site E2E.",
  );

  test("serves home, post, page, category, tag, author, redirect, and dark mode toggle", async ({
    page,
  }) => {
    // 1. Subdomain home page
    await page.goto(ACME_ORIGIN);
    await expect(
      page.getByRole("heading", { name: "Acme Notes" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: /why we built a faster blog without plugins/i,
      }),
    ).toBeVisible();
    // Draft and other-tenant posts must never appear.
    await expect(
      page.getByText(/draft: notes on calm editorial workflows/i),
    ).toHaveCount(0);
    await expect(
      page.getByText(/field notes from independent publishing/i),
    ).toHaveCount(0);

    // 2. Dark mode toggle updates root class
    await page.getByRole("button", { name: /toggle color theme/i }).click();
    const themeClass = await page.locator("html").getAttribute("class");
    expect(themeClass).toMatch(/dark|light/);

    // 3. Post page with canonical link and BlogPosting JSON-LD
    await page
      .getByRole("link", {
        name: /why we built a faster blog without plugins/i,
      })
      .click();
    await expect(page).toHaveURL(/\/faster-blog-without-plugins$/);
    await expect(
      page.locator('link[rel="canonical"]'),
    ).toHaveAttribute("href", `${ACME_ORIGIN}/faster-blog-without-plugins`);
    const jsonLd = await page
      .locator('article script[type="application/ld+json"]')
      .textContent();
    expect(jsonLd).toContain('"@type":"BlogPosting"');

    // 4. Static page (/about)
    await page.goto(`${ACME_ORIGIN}/about`);
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();

    // 5. Category, tag, and author archives
    await page.goto(`${ACME_ORIGIN}/category/performance`);
    await expect(
      page.getByRole("heading", { name: "Performance" }),
    ).toBeVisible();
    await page.goto(`${ACME_ORIGIN}/tag/nextjs`);
    await expect(
      page.getByRole("heading", { name: "#Next.js" }),
    ).toBeVisible();
    await page.goto(`${ACME_ORIGIN}/author/10000000-0000-4000-8000-000000000001`);
    await expect(
      page.getByRole("heading", { name: "Maya Patel" }),
    ).toBeVisible();

    // 6. Legacy multi-segment redirect resolves to target post
    await page.goto(`${ACME_ORIGIN}/blog/no-plugins`);
    await expect(page).toHaveURL(/\/faster-blog-without-plugins$/);

    // 7. Draft privacy and cross-tenant isolation render not-found with noindex
    // (Next.js 16 Cache Components may stream HTTP 200 with noindex + not-found UI).
    const draftRes = await page.goto(`${ACME_ORIGIN}/calm-editorial-workflows`);
    expect([200, 404]).toContain(draftRes?.status());
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(
      page.getByText(/draft: notes on calm editorial workflows/i),
    ).toHaveCount(0);
    await expect(
      page.locator('meta[name="robots"]').first(),
    ).toHaveAttribute("content", /noindex/i);

    const crossTenantRes = await page.goto(
      `${ACME_ORIGIN}/field-notes-independent-publishing`,
    );
    expect([200, 404]).toContain(crossTenantRes?.status());
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(
      page.getByText(/field notes from independent publishing/i),
    ).toHaveCount(0);
    await expect(
      page.locator('meta[name="robots"]').first(),
    ).toHaveAttribute("content", /noindex/i);

    // 8. Second tenant resolves its own isolated content
    await page.goto(DISPATCH_ORIGIN);
    await expect(
      page.getByRole("heading", { name: "Field Dispatch" }),
    ).toBeVisible();
  });

  test("serves sitemap.xml, robots.txt, rss.xml, and dynamic OG PNGs per subdomain", async ({
    request,
  }) => {
    const robots = await request.get(`${ACME_ORIGIN}/robots.txt`);
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain(`Sitemap: ${ACME_ORIGIN}/sitemap.xml`);

    const sitemap = await request.get(`${ACME_ORIGIN}/sitemap.xml`);
    expect(sitemap.status()).toBe(200);
    const sitemapText = await sitemap.text();
    expect(sitemapText).toContain(`${ACME_ORIGIN}/faster-blog-without-plugins`);
    expect(sitemapText).not.toContain("calm-editorial-workflows");
    expect(sitemapText).not.toContain("field-notes-independent-publishing");

    const rss = await request.get(`${ACME_ORIGIN}/rss.xml`);
    expect(rss.status()).toBe(200);
    expect(rss.headers()["content-type"]).toContain("application/rss+xml");
    const rssText = await rss.text();
    expect(rssText).toContain("Acme Notes");
    expect(rssText).toContain("faster-blog-without-plugins");

    const siteOg = await request.get(`${ACME_ORIGIN}/og`);
    expect(siteOg.status()).toBe(200);
    expect(siteOg.headers()["content-type"]).toContain("image/png");

    const postOg = await request.get(
      `${ACME_ORIGIN}/og/faster-blog-without-plugins`,
    );
    expect(postOg.status()).toBe(200);
    expect(postOg.headers()["content-type"]).toContain("image/png");
  });

  test("renders approved threaded comments, hides pending comments, and isolates public full-text search", async ({
    page,
  }) => {
    // 1. Approved comment + reply visible; pending comment hidden
    await page.goto(`${ACME_ORIGIN}/faster-blog-without-plugins`);
    const commentsSection = page.locator("#comments");
    await expect(
      commentsSection.getByRole("heading", { name: /comments \(2\)/i }),
    ).toBeVisible();
    await expect(commentsSection.getByText("Reader Sam")).toBeVisible();
    await expect(commentsSection.getByText("Maya Patel")).toBeVisible();
    await expect(commentsSection.getByText("Guest Alex")).toHaveCount(0);

    // 2. Public full-text search matches published post on this site
    await page.goto(`${ACME_ORIGIN}/search?q=plugins`);
    await expect(
      page.getByRole("link", {
        name: /why we built a faster blog without plugins/i,
      }),
    ).toBeVisible();

    // 3. Drafts, scheduled posts, and other-tenant posts NEVER appear in public search
    for (const secretQuery of [
      "calm+editorial",
      "postgres+indexing",
      "field+notes",
    ]) {
      await page.goto(`${ACME_ORIGIN}/search?q=${secretQuery}`);
      await expect(page.getByText(/no published posts matched/i)).toBeVisible();
    }
  });

  test("serves subscribe, membership, and cookie-free analytics beacon endpoints", async ({
    page,
    request,
  }) => {
    await page.goto(`${ACME_ORIGIN}/subscribe`);
    await expect(
      page.getByRole("heading", { name: /subscribe to acme notes/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /subscribe by email/i }),
    ).toBeVisible();

    await page.goto(`${ACME_ORIGIN}/membership`);
    await expect(
      page.getByRole("heading", { name: /acme notes membership/i }),
    ).toBeVisible();

    const beaconRes = await request.post(
      `${ACME_ORIGIN}/api/public/analytics/view`,
      {
        headers: {
          "content-type": "application/json",
          "user-agent": "Mozilla/5.0 Firefox/135.0",
        },
        data: {
          path: "/faster-blog-without-plugins",
          postSlug: "faster-blog-without-plugins",
          referrer: "https://news.ycombinator.com/item?id=1",
        },
      },
    );
    expect(beaconRes.status()).toBe(204);
    expect(beaconRes.headers()["set-cookie"]).toBeUndefined();
  });
});
