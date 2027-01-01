import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  auditLogs,
  media,
  type MediaVariantRecord,
  pages,
  posts,
  sites,
} from "@/db/schema";
import {
  DEFAULT_MEDIA_MAX_UPLOAD_BYTES,
  DEFAULT_SITE_STORAGE_LIMIT_BYTES,
  getEnv,
} from "@/env";
import { AuthorizationError, requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  MediaProcessingError,
  processUploadedImage,
} from "./process";
import {
  buildPublicMediaUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
  getStorageObjectBytes,
  headStorageObject,
  putProcessedObject,
} from "./s3";
import {
  type AllowedMediaMimeType,
  buildMediaObjectKey,
  buildMediaVariantKey,
  buildPendingObjectKey,
  escapeLikePattern,
  type ListMediaQuery,
  type PresignMediaInput,
  sanitizeDisplayFilename,
  suggestAltTextFromFilename,
} from "./validation";

export interface SiteStorageUsage {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  fileCount: number;
  maxUploadBytes: number;
}

export interface MediaAssetItem {
  id: string;
  siteId: string;
  uploadedByUserId: string | null;
  storageKey: string;
  url: string;
  srcSet: string;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number;
  totalSizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string;
  status: string;
  isUsed: boolean;
  variants: Array<{
    width: number;
    height: number;
    url: string;
    sizeBytes: number;
  }>;
  createdAt: string;
}

export interface PresignMediaResult {
  mediaId: string;
  uploadUrl: string;
  expiresInSeconds: number;
  suggestedAltText: string;
  maxUploadBytes: number;
  usage: SiteStorageUsage;
}

function getEffectiveMaxUploadBytes(): number {
  return getEnv().MEDIA_MAX_UPLOAD_BYTES ?? DEFAULT_MEDIA_MAX_UPLOAD_BYTES;
}

function getEffectiveDefaultStorageLimit(): number {
  return getEnv().SITE_STORAGE_LIMIT_BYTES ?? DEFAULT_SITE_STORAGE_LIMIT_BYTES;
}

function buildSrcSet(
  mainUrl: string,
  mainWidth: number | null,
  variants: Array<{ width: number; url: string }>,
): string {
  const parts = variants.map((v) => `${v.url} ${v.width}w`);
  if (mainWidth) {
    parts.push(`${mainUrl} ${mainWidth}w`);
  }
  return parts.join(", ");
}

function formatMediaItem(
  row: {
    id: string;
    siteId: string;
    uploadedByUserId: string | null;
    storageKey: string;
    originalFilename: string | null;
    mimeType: string;
    sizeBytes: number;
    totalSizeBytes: number;
    width: number | null;
    height: number | null;
    variants: MediaVariantRecord[];
    altText: string;
    status: string;
    createdAt: Date;
  },
  isUsed: boolean,
): MediaAssetItem {
  const url = buildPublicMediaUrl(row.storageKey);
  const formattedVariants = (row.variants ?? []).map((v) => ({
    width: v.width,
    height: v.height,
    url: buildPublicMediaUrl(v.storageKey),
    sizeBytes: v.sizeBytes,
  }));
  return {
    id: row.id,
    siteId: row.siteId,
    uploadedByUserId: row.uploadedByUserId,
    storageKey: row.storageKey,
    url,
    srcSet: buildSrcSet(url, row.width, formattedVariants),
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    totalSizeBytes:
      row.totalSizeBytes > 0 ? row.totalSizeBytes : row.sizeBytes,
    width: row.width,
    height: row.height,
    altText: row.altText,
    status: row.status,
    isUsed,
    variants: formattedVariants,
    createdAt: row.createdAt.toISOString(),
  };
}

type DbExecutor = Pick<AppDb, "select" | "insert" | "update" | "delete">;

async function computeSiteStorageUsage(
  tx: DbExecutor,
  siteId: string,
  lockSiteRow: boolean,
): Promise<SiteStorageUsage> {
  const siteQuery = tx
    .select({ storageLimitBytes: sites.storageLimitBytes })
    .from(sites)
    .where(and(eq(sites.id, siteId), isNull(sites.deletedAt)))
    .limit(1);

  const siteRows = lockSiteRow ? await siteQuery.for("update") : await siteQuery;
  const site = siteRows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  const limitBytes =
    site.storageLimitBytes > 0
      ? site.storageLimitBytes
      : getEffectiveDefaultStorageLimit();

  const usageRows = await tx
    .select({
      usedBytes: sql<number>`COALESCE(SUM(GREATEST(${media.totalSizeBytes}, ${media.sizeBytes})), 0)::bigint`,
      fileCount: sql<number>`COUNT(*)::int`,
    })
    .from(media)
    .where(
      and(
        eq(media.siteId, siteId),
        inArray(media.status, ["pending", "ready"]),
        isNull(media.deletedAt),
      ),
    );

  const usedBytes = Number(usageRows[0]?.usedBytes ?? 0);
  const fileCount = Number(usageRows[0]?.fileCount ?? 0);

  return {
    usedBytes,
    limitBytes,
    remainingBytes: Math.max(0, limitBytes - usedBytes),
    fileCount,
    maxUploadBytes: getEffectiveMaxUploadBytes(),
  };
}

async function getUsedMediaIdSet(
  db: AppDb,
  siteId: string,
  mediaIds: string[],
): Promise<Set<string>> {
  if (mediaIds.length === 0) {
    return new Set();
  }
  const [postRows, pageRows] = await Promise.all([
    db
      .select({
        coverMediaId: posts.coverMediaId,
        ogImageMediaId: posts.ogImageMediaId,
      })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          isNull(posts.deletedAt),
          or(
            inArray(posts.coverMediaId, mediaIds),
            inArray(posts.ogImageMediaId, mediaIds),
          ),
        ),
      ),
    db
      .select({ coverMediaId: pages.coverMediaId })
      .from(pages)
      .where(
        and(
          eq(pages.siteId, siteId),
          isNull(pages.deletedAt),
          inArray(pages.coverMediaId, mediaIds),
        ),
      ),
  ]);

  const used = new Set<string>();
  for (const row of postRows) {
    if (row.coverMediaId) used.add(row.coverMediaId);
    if (row.ogImageMediaId) used.add(row.ogImageMediaId);
  }
  for (const row of pageRows) {
    if (row.coverMediaId) used.add(row.coverMediaId);
  }
  return used;
}

export async function listSiteMedia(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  query: ListMediaQuery,
): Promise<{ items: MediaAssetItem[]; usage: SiteStorageUsage }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const conditions = [
    eq(media.siteId, ctx.siteId),
    eq(media.status, "ready"),
    isNull(media.deletedAt),
  ];
  if (query.q && query.q.length > 0) {
    const escaped = `%${escapeLikePattern(query.q)}%`;
    conditions.push(
      sql`(${media.altText} ILIKE ${escaped} ESCAPE '\\' OR COALESCE(${media.originalFilename}, '') ILIKE ${escaped} ESCAPE '\\')`,
    );
  }

  const [rows, usage] = await Promise.all([
    db
      .select({
        id: media.id,
        siteId: media.siteId,
        uploadedByUserId: media.uploadedByUserId,
        storageKey: media.storageKey,
        originalFilename: media.originalFilename,
        mimeType: media.mimeType,
        sizeBytes: media.sizeBytes,
        totalSizeBytes: media.totalSizeBytes,
        width: media.width,
        height: media.height,
        variants: media.variants,
        altText: media.altText,
        status: media.status,
        createdAt: media.createdAt,
      })
      .from(media)
      .where(and(...conditions))
      .orderBy(desc(media.createdAt))
      .limit(query.limit)
      .offset(query.offset),
    computeSiteStorageUsage(db, ctx.siteId, false),
  ]);

  const usedSet = await getUsedMediaIdSet(
    db,
    ctx.siteId,
    rows.map((row) => row.id),
  );

  return {
    items: rows.map((row) => formatMediaItem(row, usedSet.has(row.id))),
    usage,
  };
}

export async function createPendingMediaUpload(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  input: PresignMediaInput,
): Promise<PresignMediaResult> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "media:upload");

  const maxUploadBytes = getEffectiveMaxUploadBytes();
  if (input.sizeBytes > maxUploadBytes) {
    throw new HttpError(
      413,
      `Maximum upload size is ${Math.round(maxUploadBytes / (1024 * 1024))} MB per image`,
    );
  }

  const mediaId = randomUUID();
  const safeFilename = sanitizeDisplayFilename(input.filename);
  const suggestedAltText = suggestAltTextFromFilename(safeFilename);
  const initialAlt = input.altText?.trim() || suggestedAltText;
  const pendingKey = buildPendingObjectKey(ctx.siteId, mediaId, input.mimeType);

  const presigned = await createPresignedUploadUrl({
    storageKey: pendingKey,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
  });

  const usage = await db.transaction(async (tx) => {
    const currentUsage = await computeSiteStorageUsage(tx, ctx.siteId, true);
    if (currentUsage.usedBytes + input.sizeBytes > currentUsage.limitBytes) {
      throw new HttpError(
        413,
        "Site storage limit exceeded. Delete unused media before uploading more.",
      );
    }

    await tx.insert(media).values({
      id: mediaId,
      siteId: ctx.siteId,
      uploadedByUserId: ctx.userId,
      storageKey: pendingKey,
      originalFilename: safeFilename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      totalSizeBytes: input.sizeBytes,
      altText: initialAlt,
      status: "pending",
    });

    return {
      ...currentUsage,
      usedBytes: currentUsage.usedBytes + input.sizeBytes,
      remainingBytes: Math.max(
        0,
        currentUsage.limitBytes - (currentUsage.usedBytes + input.sizeBytes),
      ),
      fileCount: currentUsage.fileCount + 1,
    };
  });

  return {
    mediaId,
    uploadUrl: presigned.uploadUrl,
    expiresInSeconds: presigned.expiresInSeconds,
    suggestedAltText,
    maxUploadBytes,
    usage,
  };
}

export async function completeMediaUpload(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  mediaId: string,
  altTextOverride?: string,
): Promise<{ item: MediaAssetItem; usage: SiteStorageUsage }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "media:upload");

  const rows = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.siteId, ctx.siteId),
        isNull(media.deletedAt),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new HttpError(404, "Media upload record not found");
  }
  if (
    ctx.role === "author" &&
    existing.uploadedByUserId !== ctx.userId
  ) {
    throw new AuthorizationError(403, "Forbidden");
  }
  if (existing.status !== "pending") {
    throw new HttpError(409, "This upload has already been finalized");
  }

  const pendingKey = existing.storageKey;
  const maxUploadBytes = getEffectiveMaxUploadBytes();
  const head = await headStorageObject(pendingKey);
  if (!head || head.contentLength <= 0) {
    throw new HttpError(
      400,
      "Uploaded file was not found in storage. Retry the upload.",
    );
  }
  if (head.contentLength > maxUploadBytes) {
    await deleteStorageObject(pendingKey);
    await db
      .update(media)
      .set({ status: "failed" })
      .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)));
    throw new HttpError(413, "Uploaded file exceeded the maximum size limit");
  }
  if (head.contentType) {
    const normalizedType = head.contentType.split(";", 1)[0]?.trim().toLowerCase();
    if (
      normalizedType &&
      normalizedType !== "application/octet-stream" &&
      normalizedType !== "image/jpeg" &&
      normalizedType !== "image/png" &&
      normalizedType !== "image/webp" &&
      normalizedType !== "image/avif"
    ) {
      await deleteStorageObject(pendingKey);
      await db
        .update(media)
        .set({ status: "failed" })
        .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)));
      throw new HttpError(
        400,
        "Disallowed upload content type (SVG, HTML, and non-image files are blocked).",
      );
    }
  }

  const rawBytes = await getStorageObjectBytes(pendingKey, maxUploadBytes);
  let processed;
  try {
    processed = await processUploadedImage(rawBytes, maxUploadBytes);
  } catch (error) {
    await deleteStorageObject(pendingKey);
    await db
      .update(media)
      .set({ status: "failed" })
      .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)));
    const message =
      error instanceof MediaProcessingError
        ? error.message
        : "Uploaded file failed server image validation";
    throw new HttpError(400, message);
  }

  const mainKey = buildMediaObjectKey(ctx.siteId, mediaId);
  const variantRecords: MediaVariantRecord[] = processed.variants.map((v) => ({
    width: v.width,
    height: v.height,
    storageKey: buildMediaVariantKey(ctx.siteId, mediaId, v.width),
    sizeBytes: v.sizeBytes,
    mimeType: "image/webp",
  }));
  const totalProcessedBytes =
    processed.main.sizeBytes +
    variantRecords.reduce((sum, v) => sum + v.sizeBytes, 0);

  // Verify quota against actual processed total before writing permanent objects.
  const preCheckUsage = await computeSiteStorageUsage(db, ctx.siteId, false);
  const projectedBytes =
    preCheckUsage.usedBytes - existing.totalSizeBytes + totalProcessedBytes;
  if (projectedBytes > preCheckUsage.limitBytes) {
    await deleteStorageObject(pendingKey);
    await db
      .update(media)
      .set({ status: "failed" })
      .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)));
    throw new HttpError(
      413,
      "Processed image variants exceed remaining site storage quota.",
    );
  }

  await putProcessedObject({
    storageKey: mainKey,
    body: processed.main.buffer,
    contentType: processed.main.mimeType,
  });
  for (let i = 0; i < processed.variants.length; i += 1) {
    const variantAsset = processed.variants[i];
    const variantRecord = variantRecords[i];
    if (variantAsset && variantRecord) {
      await putProcessedObject({
        storageKey: variantRecord.storageKey,
        body: variantAsset.buffer,
        contentType: variantRecord.mimeType,
      });
    }
  }
  // Remove raw pending upload so EXIF/GPS metadata never remains in storage.
  await deleteStorageObject(pendingKey);

  const finalAltText =
    altTextOverride?.trim() ||
    existing.altText.trim() ||
    suggestAltTextFromFilename(existing.originalFilename ?? "");

  const { updated, usage } = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(media)
      .set({
        storageKey: mainKey,
        mimeType: "image/webp",
        sizeBytes: processed.main.sizeBytes,
        totalSizeBytes: totalProcessedBytes,
        width: processed.main.width,
        height: processed.main.height,
        variants: variantRecords,
        altText: finalAltText,
        status: "ready",
        updatedAt: new Date(),
      })
      .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)))
      .returning();

    if (!row) {
      throw new HttpError(404, "Media record disappeared during completion");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "media.uploaded",
      targetType: "media",
      targetId: row.id,
      metadata: {
        originalMimeType: existing.mimeType as AllowedMediaMimeType,
        sizeBytes: processed.main.sizeBytes,
        totalSizeBytes: totalProcessedBytes,
        variantCount: variantRecords.length,
        metadataStripped: true,
      },
    });

    const nextUsage = await computeSiteStorageUsage(tx, ctx.siteId, false);
    return { updated: row, usage: nextUsage };
  });

  return { item: formatMediaItem(updated, false), usage };
}

export async function updateMediaAltText(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  mediaId: string,
  altText: string,
): Promise<MediaAssetItem> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "media:upload");

  const rows = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.siteId, ctx.siteId),
        eq(media.status, "ready"),
        isNull(media.deletedAt),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new HttpError(404, "Media asset not found");
  }
  if (ctx.role === "author" && existing.uploadedByUserId !== ctx.userId) {
    throw new AuthorizationError(403, "Forbidden");
  }

  const [updated] = await db
    .update(media)
    .set({ altText: altText.trim(), updatedAt: new Date() })
    .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)))
    .returning();

  if (!updated) {
    throw new HttpError(404, "Media asset not found");
  }
  const usedSet = await getUsedMediaIdSet(db, ctx.siteId, [updated.id]);
  return formatMediaItem(updated, usedSet.has(updated.id));
}

export async function deleteSiteMedia(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  mediaId: string,
): Promise<{ deletedMediaId: string; usage: SiteStorageUsage }> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const rows = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.siteId, ctx.siteId),
        isNull(media.deletedAt),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new HttpError(404, "Media asset not found");
  }

  const usedSet = await getUsedMediaIdSet(db, ctx.siteId, [existing.id]);
  const isUsed = usedSet.has(existing.id);

  requirePermission(ctx, "media:delete", {
    ownerUserId: existing.uploadedByUserId ?? undefined,
    isUsed,
  });

  if (isUsed) {
    throw new HttpError(
      409,
      "This image is currently referenced as a cover or OG image. Detach it before deleting.",
    );
  }

  const keysToDelete = [
    existing.storageKey,
    ...(existing.variants ?? []).map((v) => v.storageKey),
  ];
  await Promise.all(keysToDelete.map((key) => deleteStorageObject(key)));

  const usage = await db.transaction(async (tx) => {
    await tx
      .update(media)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(media.id, mediaId), eq(media.siteId, ctx.siteId)));

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "media.deleted",
      targetType: "media",
      targetId: mediaId,
      metadata: { freedBytes: existing.totalSizeBytes || existing.sizeBytes },
    });

    return computeSiteStorageUsage(tx, ctx.siteId, false);
  });

  return { deletedMediaId: mediaId, usage };
}
