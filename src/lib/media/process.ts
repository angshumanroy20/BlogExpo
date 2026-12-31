import "server-only";
import sharp from "sharp";
import {
  detectImageMimeFromBytes,
  looksLikeUnsafeMarkup,
} from "./validation";

export const RESPONSIVE_WIDTHS = [480, 960, 1600] as const;
const MAX_PRIMARY_EDGE = 2048;
const MAX_INPUT_PIXELS = 40_000_000;

export interface ProcessedImageAsset {
  buffer: Buffer;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: "image/webp";
}

export interface ProcessedImageResult {
  main: ProcessedImageAsset;
  variants: ProcessedImageAsset[];
}

export class MediaProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaProcessingError";
  }
}

const SHARP_ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "avif"]);

/**
 * Validates real image bytes (rejecting SVG, XML, HTML, spoofed headers, and
 * decompression bombs), strips all EXIF/GPS/IPTC/XMP location metadata by
 * re-encoding without `withMetadata()`, auto-orients pixels with `.rotate()`,
 * and generates responsive WebP variants without upscaling.
 */
export async function processUploadedImage(
  rawBytes: Uint8Array,
  maxUploadBytes: number,
): Promise<ProcessedImageResult> {
  if (rawBytes.byteLength === 0) {
    throw new MediaProcessingError("Uploaded file is empty");
  }
  if (rawBytes.byteLength > maxUploadBytes) {
    throw new MediaProcessingError(
      `File exceeds maximum allowed size (${Math.round(maxUploadBytes / (1024 * 1024))} MB)`,
    );
  }
  if (looksLikeUnsafeMarkup(rawBytes)) {
    throw new MediaProcessingError(
      "SVG, XML, and HTML uploads are blocked for security",
    );
  }

  const detectedMime = detectImageMimeFromBytes(rawBytes);
  if (!detectedMime) {
    throw new MediaProcessingError(
      "Unsupported or invalid image file signature. Use JPEG, PNG, WebP, or AVIF.",
    );
  }

  const inputBuffer = Buffer.from(rawBytes);
  let metadata;
  try {
    metadata = await sharp(inputBuffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    }).metadata();
  } catch {
    throw new MediaProcessingError(
      "Image could not be decoded safely or exceeds pixel limits.",
    );
  }

  if (!metadata.format || !SHARP_ALLOWED_FORMATS.has(metadata.format)) {
    throw new MediaProcessingError(
      "Unsupported image format detected by server decoder.",
    );
  }

  // Re-encoding with `.rotate()` preserves visual orientation while stripping
  // all EXIF/GPS/IPTC/XMP metadata because `.withMetadata()` is intentionally omitted.
  const mainResult = await sharp(inputBuffer, {
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: "error",
  })
    .rotate()
    .resize({
      width: MAX_PRIMARY_EDGE,
      height: MAX_PRIMARY_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 84, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const main: ProcessedImageAsset = {
    buffer: mainResult.data,
    width: mainResult.info.width,
    height: mainResult.info.height,
    sizeBytes: mainResult.data.byteLength,
    mimeType: "image/webp",
  };

  const variants: ProcessedImageAsset[] = [];
  for (const targetWidth of RESPONSIVE_WIDTHS) {
    if (targetWidth >= main.width) {
      continue;
    }
    const variantResult = await sharp(main.buffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    })
      .resize({
        width: targetWidth,
        withoutEnlargement: true,
      })
      .webp({ quality: 80, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    variants.push({
      buffer: variantResult.data,
      width: variantResult.info.width,
      height: variantResult.info.height,
      sizeBytes: variantResult.data.byteLength,
      mimeType: "image/webp",
    });
  }

  return { main, variants };
}
