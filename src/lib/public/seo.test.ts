import { describe, expect, it } from "vitest";
import {
  buildArticleJsonLd,
  buildRobotsTxt,
  buildRssFeedXml,
  buildWebsiteJsonLd,
  escapeXml,
  resolveCanonicalUrl,
  safeJsonLdStringify,
} from "./seo";

describe("escapeXml", () => {
  it("escapes XML special characters and strips invalid control chars", () => {
    expect(escapeXml(`A & B <tag> "q" 's'\u0007`)).toBe(
      "A &amp; B &lt;tag&gt; &quot;q&quot; &apos;s&apos;",
    );
  });
});

describe("safeJsonLdStringify", () => {
  it("escapes script-closing sequences inside JSON-LD", () => {
    const serialized = safeJsonLdStringify({ headline: "</script><script>alert(1)" });
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script\\u003e");
  });
});

describe("resolveCanonicalUrl", () => {
  it("accepts valid http(s) canonical URLs and falls back on unsafe values", () => {
    expect(
      resolveCanonicalUrl(
        "https://example.com/original",
        "https://acme.blogexpo.app/post",
      ),
    ).toBe("https://example.com/original");
    expect(
      resolveCanonicalUrl("javascript:alert(1)", "https://acme.blogexpo.app/post"),
    ).toBe("https://acme.blogexpo.app/post");
    expect(resolveCanonicalUrl(null, "https://acme.blogexpo.app/post")).toBe(
      "https://acme.blogexpo.app/post",
    );
  });
});

describe("JSON-LD, robots, and RSS builders", () => {
  it("builds Blog and BlogPosting structured data", () => {
    const siteLd = buildWebsiteJsonLd({
      name: "Acme Notes",
      description: "Notes",
      url: "https://acme-notes.blogexpo.app",
    });
    expect(siteLd["@type"]).toBe("Blog");

    const postLd = buildArticleJsonLd({
      title: "Hello",
      description: "Summary",
      url: "https://acme-notes.blogexpo.app/hello",
      imageUrl: "https://acme-notes.blogexpo.app/og/hello",
      authorName: "Maya",
      publisherName: "Acme Notes",
      publishedAt: new Date("2026-12-01T00:00:00.000Z"),
      tags: ["nextjs"],
    });
    expect(postLd["@type"]).toBe("BlogPosting");
    expect(postLd.datePublished).toBe("2026-12-01T00:00:00.000Z");
  });

  it("builds robots.txt with sitemap URL and valid escaped RSS 2.0 XML", () => {
    const robots = buildRobotsTxt("https://acme-notes.blogexpo.app/");
    expect(robots).toContain("Sitemap: https://acme-notes.blogexpo.app/sitemap.xml");
    expect(robots).toContain("Disallow: /dashboard/");

    const rss = buildRssFeedXml({
      siteName: "Acme & Co",
      siteDescription: "Fast <blogs>",
      siteOrigin: "https://acme-notes.blogexpo.app",
      items: [
        {
          title: "Hello & World",
          url: "https://acme-notes.blogexpo.app/hello",
          guid: "https://acme-notes.blogexpo.app/hello",
          description: "Desc <script>",
          authorName: "Maya",
          publishedAt: new Date("2026-12-01T00:00:00.000Z"),
          categories: ["Engineering"],
        },
      ],
    });
    expect(rss).toContain("<title>Acme &amp; Co</title>");
    expect(rss).toContain("<title>Hello &amp; World</title>");
    expect(rss).toContain("Desc &lt;script&gt;");
    expect(rss).not.toContain("<script>");
  });
});
