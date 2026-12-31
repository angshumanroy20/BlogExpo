import { describe, expect, it } from "vitest";
import {
  buildMediaObjectKey,
  buildMediaVariantKey,
  buildPendingObjectKey,
  detectImageMimeFromBytes,
  escapeLikePattern,
  looksLikeUnsafeMarkup,
  presignMediaSchema,
  sanitizeDisplayFilename,
  suggestAltTextFromFilename,
  updateMediaSchema,
} from "./validation";

describe("presignMediaSchema", () => {
  it("allows valid raster uploads and blocks SVG, oversized files, and mass assignment", () => {
    expect(
      presignMediaSchema.safeParse({
        filename: "hero.webp",
        mimeType: "image/webp",
        sizeBytes: 2048,
      }).success,
    ).toBe(true);

    // SVG explicitly blocked.
    expect(
      presignMediaSchema.safeParse({
        filename: "icon.svg",
        mimeType: "image/svg+xml",
        sizeBytes: 512,
      }).success,
    ).toBe(false);

    // Exceeds 10 MB limit.
    expect(
      presignMediaSchema.safeParse({
        filename: "huge.png",
        mimeType: "image/png",
        sizeBytes: 11 * 1024 * 1024,
      }).success,
    ).toBe(false);

    // Rejects unexpected storageKey / siteId mass assignment.
    expect(
      presignMediaSchema.safeParse({
        filename: "ok.png",
        mimeType: "image/png",
        sizeBytes: 1000,
        siteId: "other-site",
      }).success,
    ).toBe(false);
  });
});

describe("updateMediaSchema", () => {
  it("requires non-empty alt text", () => {
    expect(updateMediaSchema.safeParse({ altText: "   " }).success).toBe(false);
    expect(
      updateMediaSchema.safeParse({ altText: "Notebook on wooden desk" }).success,
    ).toBe(true);
  });
});

describe("looksLikeUnsafeMarkup and detectImageMimeFromBytes", () => {
  it("blocks SVG and XML/HTML payloads even if disguised", () => {
    const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    expect(looksLikeUnsafeMarkup(svgBytes)).toBe(true);
    expect(detectImageMimeFromBytes(svgBytes)).toBeNull();

    const bomSvg = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode('<?xml version="1.0"?><svg></svg>'),
    ]);
    expect(looksLikeUnsafeMarkup(bomSvg)).toBe(true);
    expect(detectImageMimeFromBytes(bomSvg)).toBeNull();

    const htmlBytes = new TextEncoder().encode("<!doctype html><script>x</script>");
    expect(looksLikeUnsafeMarkup(htmlBytes)).toBe(true);
    expect(detectImageMimeFromBytes(htmlBytes)).toBeNull();
  });

  it("identifies JPEG, PNG, WebP, and AVIF magic bytes", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    const avif = new Uint8Array([
      0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
    ]);

    expect(detectImageMimeFromBytes(jpeg)).toBe("image/jpeg");
    expect(detectImageMimeFromBytes(png)).toBe("image/png");
    expect(detectImageMimeFromBytes(webp)).toBe("image/webp");
    expect(detectImageMimeFromBytes(avif)).toBe("image/avif");
  });
});

describe("filename sanitization, alt-text suggestion, and storage keys", () => {
  it("strips path traversal and suggests readable alt text", () => {
    expect(sanitizeDisplayFilename("../../etc/sunset-photo.jpg")).toBe(
      "sunset-photo.jpg",
    );
    expect(suggestAltTextFromFilename("sunset_over-lake_2026.jpg")).toBe(
      "Sunset over lake",
    );
    expect(suggestAltTextFromFilename("IMG_4021.JPG")).toBe("");
    expect(suggestAltTextFromFilename("Screenshot.png")).toBe("");
  });

  it("scopes all object keys strictly under sites/{siteId}/", () => {
    expect(buildPendingObjectKey("s1", "m1", "image/jpeg")).toBe(
      "sites/s1/pending/m1.jpg",
    );
    expect(buildMediaObjectKey("s1", "m1")).toBe("sites/s1/media/m1.webp");
    expect(buildMediaVariantKey("s1", "m1", 480)).toBe(
      "sites/s1/media/m1-480w.webp",
    );
    expect(escapeLikePattern("100%_test\\a")).toBe("100\\%\\_test\\\\a");
  });
});
