import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { auditLogs, posts, user } from "@/db/schema";
import { AuthorizationError, requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import { calculateReadingTimeMinutes, type TiptapDoc } from "./content";
import {
  derivePostSlug,
  isPostStatus,
  resolvePostTransition,
  type CreatePostInput,
  type PostStatus,
  type PostTransitionAction,
  type UpdatePostInput,
} from "./validation";

export interface PostListItem {
  id: string;
  siteId: string;
  authorId: string | null;
  authorName: string;
  title: string;
  slug: string;
  excerpt: string | null;
  status: PostStatus;
  readingTimeMinutes: number;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  updatedAt: Date;
}

export interface PostDetail extends PostListItem {
  contentJson: TiptapDoc;
  coverMediaId: string | null;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  ogImageMediaId: string | null;
  noIndex: boolean;
  createdAt: Date;
}

export interface PublicPostDetail {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  contentJson: TiptapDoc;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  noIndex: boolean;
  readingTimeMinutes: number;
  authorName: string;
  publishedAt: Date | null;
}

const DELETED_AUTHOR_LABEL = "Deleted author";

function normalizeNullableString(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function listSitePosts(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  statusFilter?: PostStatus,
): Promise<PostListItem[]> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const conditions = [eq(posts.siteId, ctx.siteId), isNull(posts.deletedAt)];
  if (ctx.role === "author") {
    conditions.push(eq(posts.authorId, ctx.userId));
  }
  if (statusFilter) {
    conditions.push(eq(posts.status, statusFilter));
  }

  const rows = await db
    .select({
      id: posts.id,
      siteId: posts.siteId,
      authorId: posts.authorId,
      authorName: user.name,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      status: posts.status,
      readingTimeMinutes: posts.readingTimeMinutes,
      scheduledAt: posts.scheduledAt,
      publishedAt: posts.publishedAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(and(...conditions))
    .orderBy(desc(posts.updatedAt));

  return rows.flatMap((row) =>
    isPostStatus(row.status)
      ? [
          {
            ...row,
            authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
            status: row.status,
          },
        ]
      : [],
  );
}

export async function getSitePostById(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
): Promise<PostDetail> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const rows = await db
    .select({
      id: posts.id,
      siteId: posts.siteId,
      authorId: posts.authorId,
      authorName: user.name,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
      status: posts.status,
      coverMediaId: posts.coverMediaId,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      seoTitle: posts.seoTitle,
      seoDescription: posts.seoDescription,
      canonicalUrl: posts.canonicalUrl,
      ogImageMediaId: posts.ogImageMediaId,
      noIndex: posts.noIndex,
      readingTimeMinutes: posts.readingTimeMinutes,
      scheduledAt: posts.scheduledAt,
      publishedAt: posts.publishedAt,
      createdAt: posts.createdAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row || !isPostStatus(row.status)) {
    throw new HttpError(404, "Post not found");
  }

  if (row.status !== "published") {
    requirePermission(ctx, "post:read_drafts", {
      ownerUserId: row.authorId ?? undefined,
    });
  }

  return {
    ...row,
    authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
    status: row.status,
  };
}

export async function createSitePost(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  input: CreatePostInput,
): Promise<PostDetail> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "post:create");

  const slug = input.slug ?? derivePostSlug(input.title);
  const readingTimeMinutes = calculateReadingTimeMinutes(input.contentJson);

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(posts)
      .values({
        siteId: ctx.siteId,
        authorId: ctx.userId,
        title: input.title,
        slug,
        excerpt: normalizeNullableString(input.excerpt),
        contentJson: input.contentJson,
        status: "draft",
        coverMediaId: input.coverMediaId ?? null,
        coverImageUrl: normalizeNullableString(input.coverImageUrl),
        coverImageAlt: normalizeNullableString(input.coverImageAlt),
        seoTitle: normalizeNullableString(input.seoTitle),
        seoDescription: normalizeNullableString(input.seoDescription),
        canonicalUrl: normalizeNullableString(input.canonicalUrl),
        ogImageMediaId: input.ogImageMediaId ?? null,
        noIndex: input.noIndex ?? false,
        readingTimeMinutes,
      })
      .returning();

    const post = inserted[0];
    if (!post) {
      throw new HttpError(500, "Failed to create post");
    }

    const authorRows = await tx
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, ctx.userId))
      .limit(1);

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "post.created",
      targetType: "post",
      targetId: post.id,
      metadata: { slug: post.slug },
    });

    return {
      ...post,
      authorName: authorRows[0]?.name ?? DELETED_AUTHOR_LABEL,
      status: "draft",
    };
  });
}

export async function updateSitePost(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
  input: UpdatePostInput,
): Promise<{
  id: string;
  slug: string;
  readingTimeMinutes: number;
  updatedAt: Date;
}> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const existingRows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      status: posts.status,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const existing = existingRows[0];
  if (!existing || !isPostStatus(existing.status)) {
    throw new HttpError(404, "Post not found");
  }

  requirePermission(ctx, "post:update", {
    ownerUserId: existing.authorId ?? undefined,
    isDraft: existing.status === "draft",
  });

  if (input.expectedUpdatedAt) {
    const expectedMs = Date.parse(input.expectedUpdatedAt);
    if (
      Number.isFinite(expectedMs) &&
      existing.updatedAt.getTime() !== expectedMs
    ) {
      throw new HttpError(
        409,
        "This post was updated in another session. Reload before saving.",
      );
    }
  }

  const patch: Partial<typeof posts.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) {
    patch.title = input.title;
  }
  if (input.slug !== undefined) {
    patch.slug = input.slug;
  }
  if (input.excerpt !== undefined) {
    patch.excerpt = normalizeNullableString(input.excerpt);
  }
  if (input.contentJson !== undefined) {
    patch.contentJson = input.contentJson;
    patch.readingTimeMinutes = calculateReadingTimeMinutes(input.contentJson);
  }
  if (input.coverMediaId !== undefined) {
    patch.coverMediaId = input.coverMediaId ?? null;
  }
  if (input.coverImageUrl !== undefined) {
    patch.coverImageUrl = normalizeNullableString(input.coverImageUrl);
  }
  if (input.coverImageAlt !== undefined) {
    patch.coverImageAlt = normalizeNullableString(input.coverImageAlt);
  }
  if (input.seoTitle !== undefined) {
    patch.seoTitle = normalizeNullableString(input.seoTitle);
  }
  if (input.seoDescription !== undefined) {
    patch.seoDescription = normalizeNullableString(input.seoDescription);
  }
  if (input.canonicalUrl !== undefined) {
    patch.canonicalUrl = normalizeNullableString(input.canonicalUrl);
  }
  if (input.ogImageMediaId !== undefined) {
    patch.ogImageMediaId = input.ogImageMediaId ?? null;
  }
  if (input.noIndex !== undefined) {
    patch.noIndex = input.noIndex;
  }

  const updated = await db
    .update(posts)
    .set(patch)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .returning({
      id: posts.id,
      slug: posts.slug,
      readingTimeMinutes: posts.readingTimeMinutes,
      updatedAt: posts.updatedAt,
    });

  const row = updated[0];
  if (!row) {
    throw new HttpError(404, "Post not found");
  }

  return row;
}

export async function transitionSitePostStatus(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
  action: PostTransitionAction,
  scheduledAtIso?: string,
): Promise<{
  id: string;
  status: PostStatus;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  updatedAt: Date;
}> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const existingRows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      status: posts.status,
      scheduledAt: posts.scheduledAt,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const existing = existingRows[0];
  if (!existing || !isPostStatus(existing.status)) {
    throw new HttpError(404, "Post not found");
  }

  if (action === "submit_review") {
    requirePermission(ctx, "post:submit_review", {
      ownerUserId: existing.authorId ?? undefined,
    });
  } else if (
    action === "publish" ||
    action === "unpublish" ||
    action === "schedule"
  ) {
    requirePermission(ctx, "post:publish");
  } else if (action === "archive") {
    requirePermission(ctx, "post:archive");
  } else if (action === "restore_draft") {
    if (
      ctx.role === "author" &&
      (existing.authorId !== ctx.userId || existing.status !== "in_review")
    ) {
      throw new AuthorizationError(403, "Forbidden");
    }
  }

  const nextStatus = resolvePostTransition(existing.status, action);
  if (!nextStatus) {
    throw new HttpError(
      400,
      `Cannot perform "${action}" from status "${existing.status}"`,
    );
  }

  let nextScheduledAt: Date | null = existing.scheduledAt;
  if (nextStatus === "scheduled") {
    if (!scheduledAtIso) {
      throw new HttpError(400, "scheduledAt is required when scheduling a post");
    }
    const parsedDate = new Date(scheduledAtIso);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new HttpError(400, "Invalid scheduledAt timestamp");
    }
    nextScheduledAt = parsedDate;
  } else {
    nextScheduledAt = null;
  }

  const nextPublishedAt =
    nextStatus === "published"
      ? (existing.publishedAt ?? new Date())
      : existing.publishedAt;

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(posts)
      .set({
        status: nextStatus,
        scheduledAt: nextScheduledAt,
        publishedAt: nextPublishedAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(posts.id, postId),
          eq(posts.siteId, ctx.siteId),
          isNull(posts.deletedAt),
        ),
      )
      .returning({
        id: posts.id,
        status: posts.status,
        scheduledAt: posts.scheduledAt,
        publishedAt: posts.publishedAt,
        updatedAt: posts.updatedAt,
      });

    const row = updated[0];
    if (!row) {
      throw new HttpError(404, "Post not found");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: `post.${action}`,
      targetType: "post",
      targetId: postId,
      metadata: {
        previousStatus: existing.status,
        nextStatus,
      },
    });

    return {
      id: row.id,
      status: nextStatus,
      scheduledAt: row.scheduledAt,
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
    };
  });
}

/**
 * Soft-deletes a post (sets `deleted_at`) so slugs can be reused and history preserved.
 */
export async function deleteSitePost(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
): Promise<{ deletedPostId: string }> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const existingRows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      status: posts.status,
      slug: posts.slug,
    })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const existing = existingRows[0];
  if (!existing || !isPostStatus(existing.status)) {
    throw new HttpError(404, "Post not found");
  }

  requirePermission(ctx, "post:delete", {
    ownerUserId: existing.authorId ?? undefined,
    isDraft: existing.status === "draft",
  });

  const deletedAt = new Date();
  return db.transaction(async (tx) => {
    await tx
      .update(posts)
      .set({ deletedAt, updatedAt: deletedAt })
      .where(
        and(
          eq(posts.id, postId),
          eq(posts.siteId, ctx.siteId),
          isNull(posts.deletedAt),
        ),
      );

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "post.soft_deleted",
      targetType: "post",
      targetId: postId,
      metadata: { slug: existing.slug, previousStatus: existing.status },
    });

    return { deletedPostId: postId };
  });
}

export async function listPublishedPostsBySiteId(
  db: AppDb,
  siteId: string,
  limit = 20,
): Promise<Omit<PublicPostDetail, "contentJson">[]> {
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);

  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      seoTitle: posts.seoTitle,
      seoDescription: posts.seoDescription,
      canonicalUrl: posts.canonicalUrl,
      noIndex: posts.noIndex,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .orderBy(desc(posts.publishedAt))
    .limit(safeLimit);

  return rows.map((row) => ({
    ...row,
    authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
  }));
}

export async function getPublishedPostBySlug(
  db: AppDb,
  siteId: string,
  slug: string,
): Promise<PublicPostDetail | null> {
  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      seoTitle: posts.seoTitle,
      seoDescription: posts.seoDescription,
      canonicalUrl: posts.canonicalUrl,
      noIndex: posts.noIndex,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.slug, slug.trim().toLowerCase()),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    ...row,
    authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
  };
}
