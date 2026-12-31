import "server-only";
import { and, desc, eq, inArray, isNull, lte, max, sql } from "drizzle-orm";
import {
  auditLogs,
  posts,
  postTags,
  redirects,
  revisions,
  tags,
  user,
} from "@/db/schema";
import { AuthorizationError, requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import { normalizeSlug } from "@/lib/sites/validation";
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
  isPaid: boolean;
  createdAt: Date;
}

export interface PostRevisionSummary {
  id: string;
  version: number;
  title: string;
  slug: string;
  excerpt: string | null;
  changeSummary: string | null;
  editorName: string;
  createdAt: Date;
}

export interface PostTagSummary {
  id: string;
  name: string;
  slug: string;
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

type DbExecutor = Pick<AppDb, "select" | "insert" | "update" | "delete">;

async function insertPostRevisionSnapshot(
  tx: DbExecutor,
  params: {
    siteId: string;
    postId: string;
    editorUserId: string;
    title: string;
    slug: string;
    excerpt: string | null;
    contentJson: TiptapDoc;
    changeSummary: string | null;
  },
): Promise<number> {
  const maxRows = await tx
    .select({ maxVersion: max(revisions.version) })
    .from(revisions)
    .where(
      and(
        eq(revisions.siteId, params.siteId),
        eq(revisions.postId, params.postId),
      ),
    );
  const nextVersion = (maxRows[0]?.maxVersion ?? 0) + 1;

  await tx.insert(revisions).values({
    siteId: params.siteId,
    postId: params.postId,
    pageId: null,
    version: nextVersion,
    editorUserId: params.editorUserId,
    title: params.title,
    slug: params.slug,
    excerpt: params.excerpt,
    contentJson: params.contentJson,
    changeSummary: params.changeSummary,
  });

  return nextVersion;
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
      isPaid: posts.isPaid,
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
  const now = new Date();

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
        isPaid: input.isPaid ?? false,
        readingTimeMinutes,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const post = inserted[0];
    if (!post) {
      throw new HttpError(500, "Failed to create post");
    }

    await insertPostRevisionSnapshot(tx, {
      siteId: ctx.siteId,
      postId: post.id,
      editorUserId: ctx.userId,
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt,
      contentJson: post.contentJson,
      changeSummary: "Initial draft",
    });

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
  previousSlug: string;
  readingTimeMinutes: number;
  updatedAt: Date;
}> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const existingRows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      status: posts.status,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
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

  const expectedDate = input.expectedUpdatedAt
    ? new Date(input.expectedUpdatedAt)
    : undefined;
  if (expectedDate && Number.isNaN(expectedDate.getTime())) {
    throw new HttpError(400, "Invalid expectedUpdatedAt timestamp");
  }
  if (expectedDate && existing.updatedAt.getTime() !== expectedDate.getTime()) {
    throw new HttpError(
      409,
      "This post was updated in another tab or session. Reload before saving.",
    );
  }

  // Guarantee monotonic millisecond timestamps so concurrent edits inside the same ms still conflict.
  const nextUpdatedAt = new Date(
    Math.max(Date.now(), existing.updatedAt.getTime() + 1),
  );
  const patch: Partial<typeof posts.$inferInsert> = {
    updatedAt: nextUpdatedAt,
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
  if (input.isPaid !== undefined) {
    patch.isPaid = input.isPaid;
  }

  return db.transaction(async (tx) => {
    const whereClauses = [
      eq(posts.id, postId),
      eq(posts.siteId, ctx.siteId),
      isNull(posts.deletedAt),
    ];
    // Atomic optimistic concurrency guard prevents two simultaneous tabs overwriting each other.
    // Compare at millisecond precision because JS Date truncates PostgreSQL timestamptz microseconds.
    if (expectedDate) {
      whereClauses.push(
        sql`date_trunc('milliseconds', ${posts.updatedAt}) = ${expectedDate.toISOString()}::timestamptz`,
      );
    }

    const updated = await tx
      .update(posts)
      .set(patch)
      .where(and(...whereClauses))
      .returning({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        excerpt: posts.excerpt,
        contentJson: posts.contentJson,
        readingTimeMinutes: posts.readingTimeMinutes,
        updatedAt: posts.updatedAt,
      });

    const row = updated[0];
    if (!row) {
      if (expectedDate) {
        throw new HttpError(
          409,
          "This post was updated in another tab or session. Reload before saving.",
        );
      }
      throw new HttpError(404, "Post not found");
    }

    if (existing.status === "published" && row.slug !== existing.slug) {
      const oldPath = `/${existing.slug}`;
      const newPath = `/${row.slug}`;

      // Remove reverse redirect to prevent loops when renaming A -> B -> A.
      await tx
        .delete(redirects)
        .where(
          and(
            eq(redirects.siteId, ctx.siteId),
            eq(redirects.fromPath, newPath),
          ),
        );

      // Flatten existing redirect chains pointing to the old slug.
      await tx
        .update(redirects)
        .set({ toPath: newPath, updatedAt: nextUpdatedAt })
        .where(
          and(
            eq(redirects.siteId, ctx.siteId),
            eq(redirects.toPath, oldPath),
          ),
        );

      await tx
        .insert(redirects)
        .values({
          siteId: ctx.siteId,
          fromPath: oldPath,
          toPath: newPath,
          statusCode: 301,
          isActive: true,
          updatedAt: nextUpdatedAt,
        })
        .onConflictDoUpdate({
          target: [redirects.siteId, redirects.fromPath],
          set: {
            toPath: newPath,
            statusCode: 301,
            isActive: true,
            updatedAt: nextUpdatedAt,
          },
        });
    }

    if (input.saveRevision) {
      await insertPostRevisionSnapshot(tx, {
        siteId: ctx.siteId,
        postId: row.id,
        editorUserId: ctx.userId,
        title: row.title,
        slug: row.slug,
        excerpt: row.excerpt,
        contentJson: row.contentJson,
        changeSummary: input.revisionSummary ?? "Manual save",
      });
    }

    return {
      id: row.id,
      slug: row.slug,
      previousSlug: existing.slug,
      readingTimeMinutes: row.readingTimeMinutes,
      updatedAt: row.updatedAt,
    };
  });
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
  slug: string;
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
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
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
      throw new HttpError(
        400,
        "scheduledAt is required when scheduling a post",
      );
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

    await insertPostRevisionSnapshot(tx, {
      siteId: ctx.siteId,
      postId,
      editorUserId: ctx.userId,
      title: existing.title,
      slug: existing.slug,
      excerpt: existing.excerpt,
      contentJson: existing.contentJson,
      changeSummary: `Status changed to ${nextStatus.replace("_", " ")}`,
    });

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
      slug: existing.slug,
      status: nextStatus,
      scheduledAt: row.scheduledAt,
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
    };
  });
}

export async function listPostRevisions(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
): Promise<PostRevisionSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const postRows = await db
    .select({ id: posts.id, authorId: posts.authorId, status: posts.status })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const post = postRows[0];
  if (!post) {
    throw new HttpError(404, "Post not found");
  }
  requirePermission(ctx, "post:read_drafts", {
    ownerUserId: post.authorId ?? undefined,
  });

  const rows = await db
    .select({
      id: revisions.id,
      version: revisions.version,
      title: revisions.title,
      slug: revisions.slug,
      excerpt: revisions.excerpt,
      changeSummary: revisions.changeSummary,
      editorName: user.name,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .leftJoin(user, eq(revisions.editorUserId, user.id))
    .where(
      and(eq(revisions.siteId, ctx.siteId), eq(revisions.postId, postId)),
    )
    .orderBy(desc(revisions.version))
    .limit(50);

  return rows.map((row) => ({
    ...row,
    editorName: row.editorName ?? DELETED_AUTHOR_LABEL,
  }));
}

export async function restorePostRevision(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
  revisionId: string,
): Promise<PostDetail> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const postRows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      status: posts.status,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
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

  const currentPost = postRows[0];
  if (!currentPost || !isPostStatus(currentPost.status)) {
    throw new HttpError(404, "Post not found");
  }
  requirePermission(ctx, "post:update", {
    ownerUserId: currentPost.authorId ?? undefined,
    isDraft: currentPost.status === "draft",
  });

  const revRows = await db
    .select({
      id: revisions.id,
      version: revisions.version,
      title: revisions.title,
      slug: revisions.slug,
      excerpt: revisions.excerpt,
      contentJson: revisions.contentJson,
    })
    .from(revisions)
    .where(
      and(
        eq(revisions.id, revisionId),
        eq(revisions.siteId, ctx.siteId),
        eq(revisions.postId, postId),
      ),
    )
    .limit(1);

  const target = revRows[0];
  if (!target) {
    throw new HttpError(404, "Revision not found");
  }

  return db.transaction(async (tx) => {
    // Save safety snapshot of current state before restoring.
    await insertPostRevisionSnapshot(tx, {
      siteId: ctx.siteId,
      postId,
      editorUserId: ctx.userId,
      title: currentPost.title,
      slug: currentPost.slug,
      excerpt: currentPost.excerpt,
      contentJson: currentPost.contentJson,
      changeSummary: `Backup before restoring v${target.version}`,
    });

    const readingTimeMinutes = calculateReadingTimeMinutes(target.contentJson);
    const updated = await tx
      .update(posts)
      .set({
        title: target.title,
        slug: target.slug,
        excerpt: target.excerpt,
        contentJson: target.contentJson,
        readingTimeMinutes,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(posts.id, postId),
          eq(posts.siteId, ctx.siteId),
          isNull(posts.deletedAt),
        ),
      )
      .returning();

    const row = updated[0];
    if (!row || !isPostStatus(row.status)) {
      throw new HttpError(404, "Post not found");
    }

    await insertPostRevisionSnapshot(tx, {
      siteId: ctx.siteId,
      postId,
      editorUserId: ctx.userId,
      title: row.title,
      slug: row.slug,
      excerpt: row.excerpt,
      contentJson: row.contentJson,
      changeSummary: `Restored from v${target.version}`,
    });

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "post.revision_restored",
      targetType: "post",
      targetId: postId,
      metadata: { restoredRevisionId: revisionId, restoredVersion: target.version },
    });

    const authorRows = row.authorId
      ? await tx
          .select({ name: user.name })
          .from(user)
          .where(eq(user.id, row.authorId))
          .limit(1)
      : [];

    return {
      ...row,
      authorName: authorRows[0]?.name ?? DELETED_AUTHOR_LABEL,
      status: row.status,
    };
  });
}

export async function listPostTags(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
): Promise<PostTagSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const postRows = await db
    .select({ id: posts.id, authorId: posts.authorId, status: posts.status })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const post = postRows[0];
  if (!post) {
    throw new HttpError(404, "Post not found");
  }
  if (post.status !== "published") {
    requirePermission(ctx, "post:read_drafts", {
      ownerUserId: post.authorId ?? undefined,
    });
  }

  return db
    .select({
      id: tags.id,
      name: tags.name,
      slug: tags.slug,
    })
    .from(postTags)
    .innerJoin(
      tags,
      and(eq(postTags.tagId, tags.id), eq(postTags.siteId, tags.siteId)),
    )
    .where(and(eq(postTags.siteId, ctx.siteId), eq(postTags.postId, postId)));
}

export async function syncPostTags(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  postId: string,
  tagNames: string[],
): Promise<PostTagSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);

  const postRows = await db
    .select({ id: posts.id, authorId: posts.authorId, status: posts.status })
    .from(posts)
    .where(
      and(
        eq(posts.id, postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const post = postRows[0];
  if (!post || !isPostStatus(post.status)) {
    throw new HttpError(404, "Post not found");
  }
  requirePermission(ctx, "post:update", {
    ownerUserId: post.authorId ?? undefined,
    isDraft: post.status === "draft",
  });

  const normalized = Array.from(
    new Map(
      tagNames
        .map((raw) => ({ name: raw.trim(), slug: normalizeSlug(raw) }))
        .filter((entry) => entry.name.length > 0 && entry.slug.length > 0)
        .map((entry) => [entry.slug, entry]),
    ).values(),
  ).slice(0, 15);

  return db.transaction(async (tx) => {
    await tx
      .delete(postTags)
      .where(and(eq(postTags.siteId, ctx.siteId), eq(postTags.postId, postId)));

    if (normalized.length === 0) {
      return [];
    }

    await tx
      .insert(tags)
      .values(
        normalized.map((item) => ({
          siteId: ctx.siteId,
          name: item.name,
          slug: item.slug,
        })),
      )
      .onConflictDoNothing();

    const slugs = normalized.map((item) => item.slug);
    const tagRows = await tx
      .select({ id: tags.id, name: tags.name, slug: tags.slug })
      .from(tags)
      .where(and(eq(tags.siteId, ctx.siteId), inArray(tags.slug, slugs)));

    if (tagRows.length > 0) {
      await tx
        .insert(postTags)
        .values(
          tagRows.map((tag) => ({
            siteId: ctx.siteId,
            postId,
            tagId: tag.id,
          })),
        )
        .onConflictDoNothing();
    }

    return tagRows;
  });
}

/**
 * Promotes due scheduled posts to published. Safe to call from a scheduled job.
 */
export async function publishDueScheduledPosts(
  db: AppDb,
  now: Date = new Date(),
): Promise<number> {
  const updated = await db
    .update(posts)
    .set({
      status: "published",
      publishedAt: now,
      scheduledAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(posts.status, "scheduled"),
        lte(posts.scheduledAt, now),
        isNull(posts.deletedAt),
      ),
    )
    .returning({ id: posts.id });

  return updated.length;
}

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
