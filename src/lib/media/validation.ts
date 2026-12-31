import { z } from "zod";

export const ALLOWED_MEDIA_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export type AllowedMediaMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TO_EXT: Record<AllowedMediaMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function extensionForMimeType(mimeType: AllowedMediaMimeType): string {
  return MIME_TO_EXT[mimeType];
}

export const mediaIdSchema = z.uuid("Invalid media ID");

export const presignMediaSchema = z
  .object({
    filename: z
      .string()
      .trim()
      .min(1, "Filename is required")
      .max(200, "Filename is too long"),
    mimeType: z.enum(ALLOWED_MEDIA_MIME_TYPES, {
      message:
        "Only JPEG, PNG, WebP, and AVIF images are allowed (SVG uploads are blocked for security).",
    }),
    sizeBytes: z
      .number()
      .int("File size must be a whole number of bytes")
      .positive("File cannot be empty")
      .max(
        DEFAULT_MAX_UPLOAD_BYTES,
        "Maximum upload size is 10 MB per image",
      ),
    altText: z.string().trim().max(300).optional(),
  })
  .strict();

export const completeMediaSchema = z
  .object({
    altText: z.string().trim().max(300).optional(),
  })
  .strict();

export const updateMediaSchema = z
  .object({
    altText: z
      .string()
      .trim()
      .min(1, "Alt text is required for accessibility")
      .max(300, "Alt text must be 300 characters or fewer"),
  })
  .strict();

export const listMediaQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(24),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export type PresignMediaInput = z.infer<typeof presignMediaSchema>;
export type CompleteMediaInput = z.infer<typeof completeMediaSchema>;
export type UpdateMediaInput = z.infer<typeof updateMediaSchema>;
export type ListMediaQuery = z.infer<typeof listMediaQuerySchema>;

/**
 * Strips path separators, control characters, and dangerous characters from a
 * client-supplied filename. Used strictly for search display and alt-text suggestions
 * — NEVER used as an S3 object key.
 */
export function sanitizeDisplayFilename(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? raw;
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "")
    .trim();
  return cleaned.slice(0, 160) || "image";
}

/**
 * Rejects SVG, XML, HTML, or script-bearing payloads even when disguised under
 * a raster MIME type or extension.
 */
export function looksLikeUnsafeMarkup(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 512);
  let start = 0;
  // Strip UTF-8 BOM if present.
  if (sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) {
    start = 3;
  }
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(sample.subarray(start))
    .trimStart()
    .toLowerCase();

  if (!head) {
    return false;
  }
  return (
    head.startsWith("<svg") ||
    head.startsWith("<?xml") ||
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    head.includes("<svg") ||
    head.includes("<script") ||
    head.includes("javascript:")
  );
}

/**
 * Detects real raster image format from file signature (magic bytes).
 * Returns null for SVG, HTML, executables, or unsupported formats.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array,
): AllowedMediaMimeType | null {
  if (bytes.byteLength < 12 || looksLikeUnsafeMarkup(bytes)) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // AVIF / HEIF ISO BMFF container: ....ftyp(avif|avis|mif1|msf1)
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(
      bytes[8] ?? 0,
      bytes[9] ?? 0,
      bytes[10] ?? 0,
      bytes[11] ?? 0,
    );
    if (
      brand === "avif" ||
      brand === "avis" ||
      brand === "mif1" ||
      brand === "msf1"
    ) {
      return "image/avif";
    }
  }

  return null;
}

const GENERIC_STEM_PATTERN =
  /^(?:img|image|dsc|dscn|pxl|photo|pic|picture|screenshot|screen\s*shot|untitled|capture|whatsapp|download|file)[-_ ]?\d*$/i;

/**
 * Generates a readable alt-text suggestion from an image filename, or returns
 * an empty string when the filename is meaningless camera/screenshot noise.
 */
export function suggestAltTextFromFilename(rawFilename: string): string {
  const safe = sanitizeDisplayFilename(rawFilename);
  const withoutExt = safe.replace(/\.[^.]+$/, "");
  const cleaned = withoutExt
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, " ")
    .replace(/[-_]+/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 3 || GENERIC_STEM_PATTERN.test(cleaned)) {
    return "";
  }
  const lettersOnly = cleaned.replace(/[^a-zA-Z]/g, "");
  if (lettersOnly.length < 3) {
    return "";
  }
  return (cleaned.charAt(0).toUpperCase() + cleaned.slice(1)).slice(0, 140);
}

/**
 * Builds server-generated tenant-isolated storage keys (never trusts client paths).
 */
export function buildPendingObjectKey(
  siteId: string,
  mediaId: string,
  mimeType: AllowedMediaMimeType,
): string {
  return `sites/${siteId}/pending/${mediaId}.${extensionForMimeType(mimeType)}`;
}

export function buildMediaObjectKey(siteId: string, mediaId: string): string {
  return `sites/${siteId}/media/${mediaId}.webp`;
}

export function buildMediaVariantKey(
  siteId: string,
  mediaId: string,
  width: number,
): string {
  return `sites/${siteId}/media/${mediaId}-${width}w.webp`;
}

export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}
