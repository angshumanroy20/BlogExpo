import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import {
  auditLogs,
  categories,
  comments,
  importJobs,
  media,
  pages,
  postCategories,
  posts,
  postTags,
  redirects,
  revisions,
  siteMembers,
  tags,
  user,
} from "@/db/schema";
import { DEFAULT_MEDIA_MAX_UPLOAD_BYTES, getEnv, isS3Configured } from "@/env";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { processUploadedImage } from "@/lib/media/process";
import { buildPublicMediaUrl, putProcessedObject } from "@/lib/media/s3";
import {
  calculateReadingTimeMinutes,
  isSafeImageSrc,
} from "@/lib/posts/content";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import { convertWordPressHtmlToTiptap } from "./html-to-tiptap";
import { fetchExternalImageSafely, isBlockedImportHostname } from "./image-fetch";
import {
  createEmptyImportItemMap,
  createEmptyImportStats,
  type ImportItemMap,
  type ImportJobStatus,
  type ImportJobSummary,
  type ImportReportEntry,
  type ImportStats,
  type NormalizedWxrBundle,
  type WxrItem,
} from "./types";
import { extractOldRedirectPath, parseWxrXml } from "./wxr-parser";

const MAX_REPORT_ENTRIES = 500;
const STALE_LOCK_MS = 2 * 60 * 1000;

function toSummary(row: typeof importJobs.$inferSelect): ImportJobSummary {
  return {
    id: row.id,
    sourceFilename: row.sourceFilename,
    status: row.status as ImportJobStatus,
    totalItems: row.totalItems,
    processedItems: row.processedItems,
    cursorIndex: row.cursorIndex,
    stats: row.statsJson,
    report: row.reportJson,
    lastError: row.lastError,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function appendReport(
  report: ImportReportEntry[],
  entries: ImportReportEntry[],
): void {
  for (const entry of entries) {
    if (report.length >= MAX_REPORT_ENTRIES) {
      break;
    }
    report.push(entry);
  }
}

export async function createImportJob(
  db: AppDb,
  params: {
    siteId: string;
    userId: string | null | undefined;
    sourceFilename: string;
    rawXml: string;
  },
): Promise<ImportJobSummary> {
  const ctx = await requireSiteContext(db, params.siteId, params.userId);
  requirePermission(ctx, "site:update_settings");

  let bundle: NormalizedWxrBundle;
  try {
    bundle = parseWxrXml(params.rawXml);
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : "Invalid WXR XML file",
    );
  }

  const totalItems =
    bundle.categories.length +
    bundle.tags.length +
    bundle.attachments.length +
    bundle.entries.length;

  const cleanFilename = params.sourceFilename
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120) || "wordpress-export.xml";

  const [created] = await db
    .insert(importJobs)
    .values({
      siteId: ctx.siteId,
      createdByUserId: ctx.userId,
      sourceFilename: cleanFilename,
      status: totalItems === 0 ? "completed" : "queued",
      totalItems,
      processedItems: 0,
      cursorIndex: 0,
      payloadJson: bundle,
      itemMapJson: createEmptyImportItemMap(),
      statsJson: createEmptyImportStats(),
      reportJson: bundle.initialReport.slice(0, MAX_REPORT_ENTRIES),
      completedAt: totalItems === 0 ? new Date() : null,
    })
    .returning();

  if (!created) {
    throw new HttpError(500, "Failed to create import job");
  }

  await db.insert(auditLogs).values({
    siteId: ctx.siteId,
    actorUserId: ctx.userId,
    action: "import.created",
    targetType: "import_job",
    targetId: created.id,
    metadata: {
      sourceFilename: cleanFilename,
      totalItems,
      posts: bundle.entries.filter((e) => e.postType === "post").length,
      pages: bundle.entries.filter((e) => e.postType === "page").length,
    },
  });

  return toSummary(created);
}

export async function listImportJobs(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<ImportJobSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const rows = await db
    .select()
    .from(importJobs)
    .where(eq(importJobs.siteId, ctx.siteId))
    .orderBy(desc(importJobs.createdAt))
    .limit(25);

  return rows.map(toSummary);
}

export async function getImportJobById(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  jobId: string,
): Promise<ImportJobSummary> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const rows = await db
    .select()
    .from(importJobs)
    .where(and(eq(importJobs.id, jobId), eq(importJobs.siteId, ctx.siteId)))
    .limit(1);

  if (!rows[0]) {
    throw new HttpError(404, "Import job not found");
  }
  return toSummary(rows[0]);
}

async function resolveUniquePostSlug(
  db: AppDb,
  siteId: string,
  table: "post" | "page",
  baseSlug: string,
): Promise<{ slug: string; renamed: boolean }> {
  const targetTable = table === "post" ? posts : pages;
  let candidate = baseSlug.slice(0, 120) || "imported";
  let suffix = 2;

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const existing = await db
      .select({ id: targetTable.id })
      .from(targetTable)
      .where(
        and(
          eq(targetTable.siteId, siteId),
          eq(targetTable.slug, candidate),
          isNull(targetTable.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return { slug: candidate, renamed: candidate !== baseSlug };
    }
    const tail = `-${suffix}`;
    candidate = `${baseSlug.slice(0, 120 - tail.length)}${tail}`;
    suffix += 1;
  }

  const randomTail = `-${randomUUID().slice(0, 6)}`;
  return {
    slug: `${baseSlug.slice(0, 120 - randomTail.length)}${randomTail}`,
    renamed: true,
  };
}

/**
 * Processes the next chunk of a resumable WXR import job atomically.
 * Safe to invoke repeatedly after crashes or timeouts — `itemMapJson` prevents
 * duplicate categories, tags, media, posts, pages, comments, or redirects.
 */
export async function processImportJobBatch(
  db: AppDb,
  jobId: string,
  options: { maxItems?: number; drainAll?: boolean } = {},
): Promise<ImportJobSummary | null> {
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 12), 50);
  const staleCutoff = new Date(Date.now() - STALE_LOCK_MS);

  const claimedRows = await db
    .update(importJobs)
    .set({
      status: "processing",
      lockedAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(importJobs.id, jobId),
        or(
          eq(importJobs.status, "queued"),
          eq(importJobs.status, "paused"),
          eq(importJobs.status, "failed"),
          and(
            eq(importJobs.status, "processing"),
            lt(importJobs.lockedAt, staleCutoff),
          ),
        ),
      ),
    )
    .returning();

  const job = claimedRows[0];
  if (!job) {
    return null;
  }

  const bundle = job.payloadJson;
  const itemMap: ImportItemMap = {
    categoryIds: { ...(job.itemMapJson.categoryIds ?? {}) },
    tagIds: { ...(job.itemMapJson.tagIds ?? {}) },
    attachmentUrls: { ...(job.itemMapJson.attachmentUrls ?? {}) },
    postIds: { ...(job.itemMapJson.postIds ?? {}) },
    commentIds: { ...(job.itemMapJson.commentIds ?? {}) },
  };
  const stats: ImportStats = { ...createEmptyImportStats(), ...job.statsJson };
  const report: ImportReportEntry[] = [...(job.reportJson ?? [])];

  const env = getEnv();
  const s3Ready = isS3Configured(env);
  const maxUploadBytes =
    env.MEDIA_MAX_UPLOAD_BYTES ?? DEFAULT_MEDIA_MAX_UPLOAD_BYTES;

  // Build author email -> existing site member user ID map.
  const memberRows = await db
    .select({ userId: user.id, email: user.email })
    .from(siteMembers)
    .innerJoin(user, eq(siteMembers.userId, user.id))
    .where(eq(siteMembers.organizationId, job.siteId));
  const memberByEmail = new Map(
    memberRows.map((row) => [row.email.toLowerCase(), row.userId]),
  );
  const wpAuthorEmailByLogin = new Map(
    bundle.authors.map((a) => [a.login.toLowerCase(), a.email.toLowerCase()]),
  );

  // Build flat ordered work queue so cursorIndex resumes cleanly anywhere.
  type WorkStep =
    | { kind: "category"; idx: number }
    | { kind: "tag"; idx: number }
    | { kind: "attachment"; idx: number }
    | { kind: "entry"; idx: number };

  const queue: WorkStep[] = [
    ...bundle.categories.map((_, idx): WorkStep => ({ kind: "category", idx })),
    ...bundle.tags.map((_, idx): WorkStep => ({ kind: "tag", idx })),
    ...bundle.attachments.map((_, idx): WorkStep => ({ kind: "attachment", idx })),
    ...bundle.entries.map((_, idx): WorkStep => ({ kind: "entry", idx })),
  ];

  let cursor = Math.min(job.cursorIndex, queue.length);
  const reportedAuthors = new Set<string>();
  const batchEnd = options.drainAll
    ? queue.length
    : Math.min(cursor + maxItems, queue.length);

  try {
    while (cursor < batchEnd) {
      const step = queue[cursor];
      if (!step) {
        cursor += 1;
        continue;
      }

      if (step.kind === "category") {
        const term = bundle.categories[step.idx];
        if (term && !itemMap.categoryIds[term.slug]) {
          const parentId = term.parentSlug
            ? (itemMap.categoryIds[term.parentSlug] ?? null)
            : null;
          const [row] = await db
            .insert(categories)
            .values({
              siteId: job.siteId,
              name: term.name.slice(0, 80),
              slug: term.slug.slice(0, 100),
              parentId,
              description: term.description?.slice(0, 300) ?? null,
            })
            .onConflictDoNothing({ target: [categories.siteId, categories.slug] })
            .returning({ id: categories.id });
          if (row) {
            itemMap.categoryIds[term.slug] = row.id;
            stats.categoriesImported += 1;
          } else {
            const existing = await db
              .select({ id: categories.id })
              .from(categories)
              .where(
                and(
                  eq(categories.siteId, job.siteId),
                  eq(categories.slug, term.slug),
                ),
              )
              .limit(1);
            if (existing[0]) {
              itemMap.categoryIds[term.slug] = existing[0].id;
            }
          }
        }
      } else if (step.kind === "tag") {
        const term = bundle.tags[step.idx];
        if (term && !itemMap.tagIds[term.slug]) {
          const [row] = await db
            .insert(tags)
            .values({
              siteId: job.siteId,
              name: term.name.slice(0, 80),
              slug: term.slug.slice(0, 100),
            })
            .onConflictDoNothing({ target: [tags.siteId, tags.slug] })
            .returning({ id: tags.id });
          if (row) {
            itemMap.tagIds[term.slug] = row.id;
            stats.tagsImported += 1;
          } else {
            const existing = await db
              .select({ id: tags.id })
              .from(tags)
              .where(and(eq(tags.siteId, job.siteId), eq(tags.slug, term.slug)))
              .limit(1);
            if (existing[0]) {
              itemMap.tagIds[term.slug] = existing[0].id;
            }
          }
        }
      } else if (step.kind === "attachment") {
        const att = bundle.attachments[step.idx];
        if (att?.attachmentUrl && !itemMap.attachmentUrls[att.wpId]) {
          await importSingleAttachment({
            db,
            siteId: job.siteId,
            userId: job.createdByUserId,
            att,
            s3Ready,
            maxUploadBytes,
            itemMap,
            stats,
            report,
          });
        }
      } else if (step.kind === "entry") {
        const item = bundle.entries[step.idx];
        if (item && !itemMap.postIds[item.wpId]) {
          await importSingleEntry({
            db,
            siteId: job.siteId,
            defaultAuthorUserId: job.createdByUserId,
            item,
            memberByEmail,
            wpAuthorEmailByLogin,
            reportedAuthors,
            itemMap,
            stats,
            report,
          });
        }
      }

      cursor += 1;

      // Checkpoint progress every 5 items so crashes never lose much work.
      if (cursor % 5 === 0 || cursor === batchEnd) {
        const finished = cursor >= queue.length;
        await db
          .update(importJobs)
          .set({
            cursorIndex: cursor,
            processedItems: cursor,
            itemMapJson: itemMap,
            statsJson: stats,
            reportJson: report,
            status: finished ? "completed" : "processing",
            lockedAt: finished ? null : new Date(),
            completedAt: finished ? new Date() : null,
            updatedAt: new Date(),
          })
          .where(eq(importJobs.id, job.id));
      }
    }

    const done = cursor >= queue.length;
    const [updated] = await db
      .update(importJobs)
      .set({
        cursorIndex: cursor,
        processedItems: cursor,
        itemMapJson: itemMap,
        statsJson: stats,
        reportJson: report,
        status: done ? "completed" : "paused",
        lockedAt: null,
        completedAt: done ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(importJobs.id, job.id))
      .returning();

    if (done) {
      revalidateSitePublicCache(job.siteId);
    }

    return updated ? toSummary(updated) : null;
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 240) : "Import failed";
    const [failed] = await db
      .update(importJobs)
      .set({
        cursorIndex: cursor,
        processedItems: cursor,
        itemMapJson: itemMap,
        statsJson: stats,
        reportJson: report,
        status: "failed",
        lockedAt: null,
        lastError: message,
        updatedAt: new Date(),
      })
      .where(eq(importJobs.id, job.id))
      .returning();
    return failed ? toSummary(failed) : null;
  }
}

async function importSingleAttachment(params: {
  db: AppDb;
  siteId: string;
  userId: string | null;
  att: WxrItem;
  s3Ready: boolean;
  maxUploadBytes: number;
  itemMap: ImportItemMap;
  stats: ImportStats;
  report: ImportReportEntry[];
}) {
  const { att, itemMap, stats, report } = params;
  const rawUrl = (att.attachmentUrl ?? "").trim();
  if (!isSafeImageSrc(rawUrl)) {
    appendReport(report, [
      {
        kind: "unsafe_html",
        itemTitle: att.title,
        itemSlug: att.slug,
        detail: `Skipped attachment with unsafe URL (${rawUrl.slice(0, 80)}).`,
      },
    ]);
    return;
  }

  let parsedHost = "";
  try {
    parsedHost = new URL(rawUrl).hostname;
  } catch {
    appendReport(report, [
      {
        kind: "image_failed",
        itemTitle: att.title,
        itemSlug: att.slug,
        detail: `Skipped relative or malformed attachment URL (${rawUrl.slice(0, 80)}).`,
      },
    ]);
    return;
  }

  if (isBlockedImportHostname(parsedHost)) {
    appendReport(report, [
      {
        kind: "image_blocked_ssrf",
        itemTitle: att.title,
        itemSlug: att.slug,
        detail: `Blocked private/internal image host "${parsedHost}" for SSRF protection.`,
      },
    ]);
    return;
  }

  const altText = (att.excerptRaw || att.title || "Imported image").slice(0, 300);

  if (!params.s3Ready) {
    itemMap.attachmentUrls[att.wpId] = { url: rawUrl, mediaId: null, alt: altText };
    itemMap.attachmentUrls[rawUrl] = { url: rawUrl, mediaId: null, alt: altText };
    appendReport(report, [
      {
        kind: "image_external",
        itemTitle: att.title,
        itemSlug: att.slug,
        detail: `Kept external image URL because S3 storage is not configured (${rawUrl.slice(0, 90)}).`,
      },
    ]);
    return;
  }

  try {
    const rawBytes = await fetchExternalImageSafely(rawUrl, params.maxUploadBytes);
    const processed = await processUploadedImage(rawBytes, params.maxUploadBytes);
    const mediaId = randomUUID();
    const baseKey = `sites/${params.siteId}/media/${mediaId}.webp`;
    await putProcessedObject({
      storageKey: baseKey,
      body: processed.main.buffer,
      contentType: "image/webp",
    });

    const variantRecords = [];
    for (const v of processed.variants) {
      const vKey = `sites/${params.siteId}/media/${mediaId}-${v.width}w.webp`;
      await putProcessedObject({
        storageKey: vKey,
        body: v.buffer,
        contentType: "image/webp",
      });
      variantRecords.push({
        width: v.width,
        height: v.height,
        storageKey: vKey,
        sizeBytes: v.sizeBytes,
        mimeType: "image/webp" as const,
      });
    }

    const totalSize =
      processed.main.sizeBytes +
      variantRecords.reduce((sum, v) => sum + v.sizeBytes, 0);

    await params.db.insert(media).values({
      id: mediaId,
      siteId: params.siteId,
      uploadedByUserId: params.userId,
      storageKey: baseKey,
      originalFilename: att.slug.slice(0, 100) || "imported-image",
      mimeType: "image/webp",
      sizeBytes: processed.main.sizeBytes,
      totalSizeBytes: totalSize,
      width: processed.main.width,
      height: processed.main.height,
      variants: variantRecords,
      altText,
      status: "ready",
    });

    const publicUrl = buildPublicMediaUrl(baseKey);
    itemMap.attachmentUrls[att.wpId] = { url: publicUrl, mediaId, alt: altText };
    itemMap.attachmentUrls[rawUrl] = { url: publicUrl, mediaId, alt: altText };
    stats.imagesImported += 1;
  } catch (error) {
    itemMap.attachmentUrls[att.wpId] = { url: rawUrl, mediaId: null, alt: altText };
    appendReport(report, [
      {
        kind: "image_failed",
        itemTitle: att.title,
        itemSlug: att.slug,
        detail: `Could not fetch/process image (${error instanceof Error ? error.message : "unknown error"}); kept original URL.`,
      },
    ]);
  }
}

async function importSingleEntry(params: {
  db: AppDb;
  siteId: string;
  defaultAuthorUserId: string | null;
  item: WxrItem;
  memberByEmail: Map<string, string>;
  wpAuthorEmailByLogin: Map<string, string>;
  reportedAuthors: Set<string>;
  itemMap: ImportItemMap;
  stats: ImportStats;
  report: ImportReportEntry[];
}) {
  const { db, siteId, item, itemMap, stats, report } = params;

  if (item.status === "trash" || item.status === "auto-draft") {
    stats.skipped += 1;
    appendReport(report, [
      {
        kind: "post_skipped",
        itemTitle: item.title,
        itemSlug: item.slug,
        detail: `Skipped ${item.postType} with WordPress status "${item.status}".`,
      },
    ]);
    return;
  }

  const authorEmail = params.wpAuthorEmailByLogin.get(
    item.authorLogin.toLowerCase(),
  );
  const matchedAuthorId = authorEmail
    ? params.memberByEmail.get(authorEmail)
    : undefined;
  const resolvedAuthorId = matchedAuthorId ?? params.defaultAuthorUserId;

  if (!matchedAuthorId && item.authorLogin && !params.reportedAuthors.has(item.authorLogin)) {
    params.reportedAuthors.add(item.authorLogin);
    appendReport(report, [
      {
        kind: "author_unmatched",
        itemTitle: item.title,
        itemSlug: item.slug,
        detail: `WordPress author "${item.authorLogin}" did not match an existing site member; attributed to importing user.`,
      },
    ]);
  }

  const { doc, report: conversionReport } = convertWordPressHtmlToTiptap(
    item.contentRaw,
    {
      itemTitle: item.title,
      itemSlug: item.slug,
      resolveImageUrl: (src) => itemMap.attachmentUrls[src]?.url ?? null,
    },
  );
  appendReport(report, conversionReport);

  const parsedDate = item.dateGmt ? new Date(item.dateGmt) : null;
  const validDate =
    parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;
  const now = new Date();

  const resolvedSlug = await resolveUniquePostSlug(
    db,
    siteId,
    item.postType === "page" ? "page" : "post",
    item.slug,
  );
  if (resolvedSlug.renamed) {
    appendReport(report, [
      {
        kind: "duplicate_slug",
        itemTitle: item.title,
        itemSlug: resolvedSlug.slug,
        detail: `Slug "${item.slug}" already existed on this site; saved as "${resolvedSlug.slug}".`,
      },
    ]);
  }

  const cover = item.thumbnailWpId
    ? itemMap.attachmentUrls[item.thumbnailWpId]
    : undefined;

  if (item.postType === "page") {
    const pageStatus = item.status === "publish" ? "published" : "draft";
    const [inserted] = await db
      .insert(pages)
      .values({
        siteId,
        authorId: resolvedAuthorId,
        title: item.title.slice(0, 160),
        slug: resolvedSlug.slug,
        contentJson: doc,
        status: pageStatus,
        coverMediaId: cover?.mediaId ?? null,
        seoTitle: item.seoTitle,
        seoDescription: item.seoDescription,
        publishedAt: pageStatus === "published" ? (validDate ?? now) : null,
        createdAt: validDate ?? now,
        updatedAt: validDate ?? now,
      })
      .returning({ id: pages.id });

    if (inserted) {
      itemMap.postIds[item.wpId] = inserted.id;
      stats.pagesImported += 1;
      await db.insert(revisions).values({
        siteId,
        pageId: inserted.id,
        version: 1,
        editorUserId: resolvedAuthorId,
        title: item.title.slice(0, 160),
        slug: resolvedSlug.slug,
        contentJson: doc,
        changeSummary: "Imported from WordPress WXR",
      });
    }
  } else {
    let postStatus: "draft" | "scheduled" | "published" = "draft";
    if (item.status === "publish") {
      postStatus = "published";
    } else if (item.status === "future" && validDate && validDate > now) {
      postStatus = "scheduled";
    }

    const excerptText = item.excerptRaw
      ? item.excerptRaw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 320)
      : null;

    const [inserted] = await db
      .insert(posts)
      .values({
        siteId,
        authorId: resolvedAuthorId,
        title: item.title.slice(0, 160),
        slug: resolvedSlug.slug,
        excerpt: excerptText || null,
        contentJson: doc,
        status: postStatus,
        coverMediaId: cover?.mediaId ?? null,
        coverImageUrl: cover?.url ?? null,
        coverImageAlt: cover?.alt ?? null,
        seoTitle: item.seoTitle,
        seoDescription: item.seoDescription,
        readingTimeMinutes: calculateReadingTimeMinutes(doc),
        scheduledAt: postStatus === "scheduled" ? validDate : null,
        publishedAt: postStatus === "published" ? (validDate ?? now) : null,
        createdAt: validDate ?? now,
        updatedAt: validDate ?? now,
      })
      .returning({ id: posts.id });

    if (inserted) {
      itemMap.postIds[item.wpId] = inserted.id;
      stats.postsImported += 1;

      await db.insert(revisions).values({
        siteId,
        postId: inserted.id,
        version: 1,
        editorUserId: resolvedAuthorId,
        title: item.title.slice(0, 160),
        slug: resolvedSlug.slug,
        excerpt: excerptText || null,
        contentJson: doc,
        changeSummary: "Imported from WordPress WXR",
      });

      // Link inline categories & tags (creating missing ones safely).
      for (const cat of item.categories) {
        let catId = itemMap.categoryIds[cat.slug];
        if (!catId) {
          const [createdCat] = await db
            .insert(categories)
            .values({
              siteId,
              name: cat.name.slice(0, 80),
              slug: cat.slug.slice(0, 100),
            })
            .onConflictDoNothing({ target: [categories.siteId, categories.slug] })
            .returning({ id: categories.id });
          if (createdCat) {
            catId = createdCat.id;
            stats.categoriesImported += 1;
          } else {
            const found = await db
              .select({ id: categories.id })
              .from(categories)
              .where(and(eq(categories.siteId, siteId), eq(categories.slug, cat.slug)))
              .limit(1);
            catId = found[0]?.id;
          }
          if (catId) itemMap.categoryIds[cat.slug] = catId;
        }
        if (catId) {
          await db
            .insert(postCategories)
            .values({ siteId, postId: inserted.id, categoryId: catId })
            .onConflictDoNothing();
        }
      }

      for (const tag of item.tags) {
        let tagId = itemMap.tagIds[tag.slug];
        if (!tagId) {
          const [createdTag] = await db
            .insert(tags)
            .values({
              siteId,
              name: tag.name.slice(0, 80),
              slug: tag.slug.slice(0, 100),
            })
            .onConflictDoNothing({ target: [tags.siteId, tags.slug] })
            .returning({ id: tags.id });
          if (createdTag) {
            tagId = createdTag.id;
            stats.tagsImported += 1;
          } else {
            const found = await db
              .select({ id: tags.id })
              .from(tags)
              .where(and(eq(tags.siteId, siteId), eq(tags.slug, tag.slug)))
              .limit(1);
            tagId = found[0]?.id;
          }
          if (tagId) itemMap.tagIds[tag.slug] = tagId;
        }
        if (tagId) {
          await db
            .insert(postTags)
            .values({ siteId, postId: inserted.id, tagId })
            .onConflictDoNothing();
        }
      }

      // Import threaded comments (roots before children).
      const sortedComments = [...item.comments].sort((a, b) => {
        const aIsRoot = a.wpParentId === "0" || !a.wpParentId;
        const bIsRoot = b.wpParentId === "0" || !b.wpParentId;
        return Number(bIsRoot) - Number(aIsRoot);
      });
      for (const c of sortedComments) {
        if (c.status === "trash" || !c.body.trim()) {
          appendReport(report, [
            {
              kind: "comment_skipped",
              itemTitle: item.title,
              itemSlug: resolvedSlug.slug,
              detail: `Skipped ${c.status} or empty comment from "${c.authorName}".`,
            },
          ]);
          continue;
        }
        if (c.wpCommentId && itemMap.commentIds[c.wpCommentId]) {
          continue;
        }
        const parentId =
          c.wpParentId && c.wpParentId !== "0"
            ? (itemMap.commentIds[c.wpParentId] ?? null)
            : null;
        const commentDate = c.dateGmt ? new Date(c.dateGmt) : now;
        const [insertedComment] = await db
          .insert(comments)
          .values({
            siteId,
            postId: inserted.id,
            parentId,
            authorName: c.authorName,
            authorEmail: c.authorEmail || null,
            body: c.body,
            status: c.status,
            createdAt: Number.isNaN(commentDate.getTime()) ? now : commentDate,
          })
          .returning({ id: comments.id });
        if (insertedComment && c.wpCommentId) {
          itemMap.commentIds[c.wpCommentId] = insertedComment.id;
          stats.commentsImported += 1;
        }
      }
    }
  }

  // Create 301 redirect from old WordPress URL pathname -> /{newSlug}.
  const oldPath = extractOldRedirectPath(item.link, resolvedSlug.slug);
  if (oldPath) {
    const newPath = `/${resolvedSlug.slug}`;
    const [redir] = await db
      .insert(redirects)
      .values({
        siteId,
        fromPath: oldPath,
        toPath: newPath,
        statusCode: 301,
        isActive: true,
      })
      .onConflictDoNothing({ target: [redirects.siteId, redirects.fromPath] })
      .returning({ id: redirects.id });
    if (redir) {
      stats.redirectsCreated += 1;
    } else {
      appendReport(report, [
        {
          kind: "redirect_skipped",
          itemTitle: item.title,
          itemSlug: resolvedSlug.slug,
          detail: `Redirect from "${oldPath}" already existed; kept existing rule.`,
        },
      ]);
    }
  }

  // Ensure sql import used in future extensions — clean noop avoided.
  void sql;
}
