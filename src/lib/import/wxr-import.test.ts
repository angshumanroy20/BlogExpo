import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tiptapDocSchema } from "@/lib/posts/content";
import { convertWordPressHtmlToTiptap } from "./html-to-tiptap";
import { isBlockedImportHostname, isPrivateOrReservedIp } from "./image-fetch";
import { extractOldRedirectPath, parseWxrXml } from "./wxr-parser";

const MESSY_XML = readFileSync(
  path.join(__dirname, "fixtures", "messy-wp-export.xml"),
  "utf8",
);

describe("WordPress WXR parser & messy HTML -> Tiptap conversion", () => {
  it("strips DOCTYPE/ENTITY declarations (XXE defense) and parses authors, terms, attachments, posts, pages, and comments", () => {
    const bundle = parseWxrXml(MESSY_XML);

    expect(
      bundle.initialReport.some((r) => r.kind === "xxe_stripped"),
    ).toBe(true);
    expect(bundle.siteTitle).toBe("Messy Legacy Blog & Notes");
    expect(bundle.authors).toHaveLength(2);
    expect(bundle.categories).toHaveLength(2);
    expect(bundle.categories[1]?.parentSlug).toBe("engineering");
    expect(bundle.tags).toHaveLength(1);
    expect(bundle.attachments).toHaveLength(2);
    expect(bundle.entries).toHaveLength(4);

    const messyPost = bundle.entries[0]!;
    expect(messyPost.slug).toBe("messy-gutenberg-post");
    expect(messyPost.dateGmt).toBe("2023-05-12T09:30:00.000Z");
    expect(messyPost.thumbnailWpId).toBe("101");
    expect(messyPost.seoTitle).toBe("SEO Title Override");
    expect(messyPost.seoDescription).toBe("SEO Description Override");
    expect(messyPost.comments).toHaveLength(4);
    expect(messyPost.comments.map((c) => c.status)).toEqual([
      "approved",
      "approved",
      "spam",
      "trash",
    ]);

    // 0000-00-00 date falls back cleanly to pubDate.
    const plainPost = bundle.entries[1]!;
    expect(plainPost.dateGmt).toBe("2024-01-02T14:00:00.000Z");
  });

  it("converts messy Gutenberg/HTML to schema-valid Tiptap JSON and reports every unconverted item", () => {
    const bundle = parseWxrXml(MESSY_XML);
    const messyPost = bundle.entries[0]!;

    const { doc, report } = convertWordPressHtmlToTiptap(messyPost.contentRaw, {
      itemTitle: messyPost.title,
      itemSlug: messyPost.slug,
      resolveImageUrl: (src) =>
        src === "https://cdn.example.com/uploads/hero.jpg"
          ? "https://r2.blogexpo.app/sites/1/media/hero.webp"
          : null,
    });

    // Final document MUST satisfy strict Zod Tiptap schema.
    expect(tiptapDocSchema.safeParse(doc).success).toBe(true);

    const serialized = JSON.stringify(doc);
    // Unsafe scripts/styles/links/iframes MUST be stripped.
    expect(serialized).not.toContain("alert(");
    expect(serialized).not.toContain("javascript:");
    expect(serialized).not.toContain("evil.example");
    // Safe image was rewritten to R2 WebP URL and caption survived.
    expect(serialized).toContain("https://r2.blogexpo.app/sites/1/media/hero.webp");
    expect(serialized).toContain("A caption survives");
    // Safe YouTube embed was canonicalized to youtube-nocookie.
    expect(serialized).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    // Code block preserved bracket literal "[gallery]" untouched.
    expect(serialized).toContain("const arr = [gallery];");
    // Devanagari & table & blockquote & list survived.
    expect(serialized).toContain("नमस्ते");
    expect(serialized).toContain('"type":"table"');
    expect(serialized).toContain('"type":"blockquote"');
    expect(serialized).toContain('"type":"bulletList"');
    expect(serialized).toContain('"type":"horizontalRule"');
    // H1 normalized down to H2.
    expect(doc.content[0]).toMatchObject({
      type: "heading",
      attrs: { level: 2 },
    });

    // Report lists shortcodes, dynamic Gutenberg block, unsafe HTML, and unsupported iframe.
    const kinds = new Set(report.map((r) => r.kind));
    expect(kinds.has("shortcode")).toBe(true);
    expect(kinds.has("unsafe_html")).toBe(true);
    expect(kinds.has("unsupported_embed")).toBe(true);
    expect(report.some((r) => r.detail.includes("[gallery]"))).toBe(true);
    expect(report.some((r) => r.detail.includes("[contact-form-7]"))).toBe(true);
    expect(report.some((r) => r.detail.includes("jetpack/contact-form"))).toBe(true);
    expect(report.some((r) => r.detail.includes("[custom_cta]"))).toBe(true);
  });

  it("handles classic wpautop plaintext while preserving harmless [sic] prose", () => {
    const bundle = parseWxrXml(MESSY_XML);
    const plainPost = bundle.entries[1]!;
    const { doc, report } = convertWordPressHtmlToTiptap(plainPost.contentRaw, {
      itemTitle: plainPost.title,
      itemSlug: plainPost.slug,
    });
    expect(tiptapDocSchema.safeParse(doc).success).toBe(true);
    expect(doc.content).toHaveLength(2);
    expect(JSON.stringify(doc)).toContain("[sic]");
    expect(report).toHaveLength(0);
  });

  it("extracts normalized 301 redirect paths and skips self-redirects", () => {
    expect(
      extractOldRedirectPath(
        "https://old.example.com/2023/05/12/messy-gutenberg-post/",
        "messy-gutenberg-post",
      ),
    ).toBe("/2023/05/12/messy-gutenberg-post");
    expect(
      extractOldRedirectPath(
        "https://old.example.com/company/about-us/",
        "about",
      ),
    ).toBe("/company/about-us");
    expect(
      extractOldRedirectPath(
        "https://old.example.com/classic-plaintext-essay/",
        "classic-plaintext-essay",
      ),
    ).toBeNull();
    expect(
      extractOldRedirectPath("https://old.example.com/", "home"),
    ).toBeNull();
  });

  it("blocks private, loopback, link-local, and localhost image URLs (SSRF guard)", () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.10")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isBlockedImportHostname("localhost")).toBe(true);
    expect(isBlockedImportHostname("127.0.0.1")).toBe(true);
    expect(isBlockedImportHostname("cdn.example.com")).toBe(false);
  });
});
