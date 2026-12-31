import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MediaProcessingError, processUploadedImage } from "./process";

describe("processUploadedImage", () => {
  it("strips EXIF/location metadata and generates responsive WebP sizes without upscaling", async () => {
    // Create a synthetic JPEG containing EXIF metadata.
    const withExif = await sharp({
      create: {
        width: 1800,
        height: 1200,
        channels: 3,
        background: { r: 30, g: 80, b: 140 },
      },
    })
      .withExif({
        IFD0: {
          ImageDescription: "Secret GPS test photo",
          Artist: "Test Camera",
        },
      })
      .jpeg({ quality: 85 })
      .toBuffer();

    const originalMeta = await sharp(withExif).metadata();
    expect(originalMeta.exif).toBeDefined();

    const result = await processUploadedImage(withExif, 10 * 1024 * 1024);
    expect(result.main.mimeType).toBe("image/webp");
    expect(result.main.width).toBe(1800);
    expect(result.main.height).toBe(1200);

    // Verify all metadata was stripped from the processed main image and variants.
    const processedMeta = await sharp(result.main.buffer).metadata();
    expect(processedMeta.exif).toBeUndefined();
    expect(processedMeta.iptc).toBeUndefined();
    expect(processedMeta.xmp).toBeUndefined();

    // Responsive widths strictly smaller than 1800px: 480, 960, 1600.
    expect(result.variants.map((v) => v.width)).toEqual([480, 960, 1600]);
    for (const variant of result.variants) {
      const vMeta = await sharp(variant.buffer).metadata();
      expect(vMeta.exif).toBeUndefined();
      expect(variant.mimeType).toBe("image/webp");
    }
  });

  it("does not upscale small images", async () => {
    const smallPng = await sharp({
      create: {
        width: 300,
        height: 200,
        channels: 4,
        background: { r: 200, g: 50, b: 50, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const result = await processUploadedImage(smallPng, 10 * 1024 * 1024);
    expect(result.main.width).toBe(300);
    expect(result.variants).toEqual([]);
  });

  it("rejects disguised SVG, corrupt bytes, and oversized uploads", async () => {
    const fakeSvg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    await expect(
      processUploadedImage(fakeSvg, 10 * 1024 * 1024),
    ).rejects.toBeInstanceOf(MediaProcessingError);

    const corruptBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    await expect(
      processUploadedImage(corruptBytes, 10 * 1024 * 1024),
    ).rejects.toBeInstanceOf(MediaProcessingError);

    const tinyBuf = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    await expect(processUploadedImage(tinyBuf, 4)).rejects.toBeInstanceOf(
      MediaProcessingError,
    );
  });
});
