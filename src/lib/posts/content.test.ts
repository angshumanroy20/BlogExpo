import { describe, expect, it } from "vitest";
import {
  calculateReadingTimeMinutes,
  EMPTY_TIPTAP_DOC,
  isAllowedCanonicalEmbedSrc,
  isSafeHref,
  isSafeImageSrc,
  parseSafeEmbedUrl,
  tiptapDocSchema,
} from "./content";

describe("URL safety helpers", () => {
  it("allows safe href protocols and relative paths", () => {
    expect(isSafeHref("https://example.com/post")).toBe(true);
    expect(isSafeHref("http://example.com")).toBe(true);
    expect(isSafeHref("mailto:hello@example.com")).toBe(true);
    expect(isSafeHref("/about")).toBe(true);
    expect(isSafeHref("#section")).toBe(true);
  });

  it("blocks dangerous or ambiguous hrefs", () => {
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHref("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHref("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeHref("//evil.example/path")).toBe(false);
    expect(isSafeHref("")).toBe(false);
  });

  it("blocks mailto and data URLs for images", () => {
    expect(isSafeImageSrc("https://cdn.example.com/a.webp")).toBe(true);
    expect(isSafeImageSrc("/media/a.png")).toBe(true);
    expect(isSafeImageSrc("mailto:a@example.com")).toBe(false);
    expect(isSafeImageSrc("data:image/svg+xml,<svg/>")).toBe(false);
    expect(isSafeImageSrc("javascript:alert(1)")).toBe(false);
  });
});

describe("tiptapDocSchema", () => {
  it("accepts empty and rich allowlisted documents", () => {
    expect(tiptapDocSchema.safeParse(EMPTY_TIPTAP_DOC).success).toBe(true);

    const richDoc = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Hello" }],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Read more",
              marks: [
                { type: "bold" },
                { type: "link", attrs: { href: "https://example.com" } },
              ],
            },
          ],
        },
        {
          type: "image",
          attrs: { src: "https://cdn.example.com/cover.jpg", alt: "Cover" },
        },
        { type: "horizontalRule" },
      ],
    };
    expect(tiptapDocSchema.safeParse(richDoc).success).toBe(true);
  });

  it("rejects unknown nodes, disallowed heading levels, and unsafe URLs", () => {
    expect(
      tiptapDocSchema.safeParse({
        type: "doc",
        content: [{ type: "script", text: "alert(1)" }],
      }).success,
    ).toBe(false);

    expect(
      tiptapDocSchema.safeParse({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Disallowed H1" }],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      tiptapDocSchema.safeParse({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Click",
                marks: [
                  { type: "link", attrs: { href: "javascript:alert(1)" } },
                ],
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects deeply nested documents", () => {
    let node: Record<string, unknown> = {
      type: "paragraph",
      content: [{ type: "text", text: "deep" }],
    };
    for (let i = 0; i < 15; i += 1) {
      node = { type: "blockquote", content: [node] };
    }
    expect(
      tiptapDocSchema.safeParse({ type: "doc", content: [node] }).success,
    ).toBe(false);
  });
});

describe("calculateReadingTimeMinutes", () => {
  it("returns at least 1 minute and scales at 200 words per minute", () => {
    expect(calculateReadingTimeMinutes(EMPTY_TIPTAP_DOC)).toBe(1);
    const words = Array.from({ length: 450 }, () => "word").join(" ");
    expect(
      calculateReadingTimeMinutes({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: words }] },
        ],
      }),
    ).toBe(3);
  });
});

describe("parseSafeEmbedUrl and table/embed AST nodes", () => {
  it("normalizes YouTube and Vimeo URLs to canonical embed URLs", () => {
    expect(
      parseSafeEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ).toEqual({
      src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      provider: "youtube",
    });
    expect(parseSafeEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toEqual({
      src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      provider: "youtube",
    });
    expect(parseSafeEmbedUrl("https://vimeo.com/123456789")).toEqual({
      src: "https://player.vimeo.com/video/123456789",
      provider: "vimeo",
    });
  });

  it("blocks unsupported or malicious embed URLs", () => {
    expect(parseSafeEmbedUrl("http://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(parseSafeEmbedUrl("https://evil.example/embed/abc")).toBeNull();
    expect(parseSafeEmbedUrl("javascript:alert(1)")).toBeNull();
    expect(
      isAllowedCanonicalEmbedSrc("https://www.youtube.com/embed/dQw4w9WgXcQ"),
    ).toBe(false);
    expect(
      isAllowedCanonicalEmbedSrc(
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
      ),
    ).toBe(false);
  });

  it("accepts valid table and embed nodes and rejects forged embed URLs", () => {
    const valid = tiptapDocSchema.safeParse({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Name" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "BlogExpo" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "embed",
          attrs: {
            src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
            provider: "youtube",
            title: "Demo video",
          },
        },
      ],
    });
    expect(valid.success).toBe(true);

    const forged = tiptapDocSchema.safeParse({
      type: "doc",
      content: [
        {
          type: "embed",
          attrs: {
            src: "https://evil.example/phish",
            provider: "youtube",
          },
        },
      ],
    });
    expect(forged.success).toBe(false);
  });
});
