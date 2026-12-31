import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  auditLogs,
  comments,
  posts,
  siteMembers,
  sites,
} from "@/db/schema";
import { hasSitePermission, requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { isSiteRole } from "@/lib/permissions";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  type CommentModerationAction,
  type CommentStatus,
  detectCommentSpam,
  isCommentStatus,
  type SubmitCommentInput,
} from "./validation";

export interface PublicCommentNode {
  id: string;
  parentId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  replies: PublicCommentNode[];
}

export interface ModerationCommentItem {
  id: string;
  siteId: string;
  postId: string;
  postTitle: string;
  postSlug: string;
  parentId: string | null;
  authorName: string;
  authorEmail: string | null;
  body: string;
  status: CommentStatus;
  createdAt: string;
}

export interface ModerationQueueCounts {
  pending: number;
  approved: number;
  spam: number;
}

/**
 * Public read: strictly approved, non-deleted comments on a single post in a
 * single site. Never exposes `authorEmail` or internal fields.
 */
export async function listApprovedCommentsForPost(
  db: AppDb,
  siteId: string,
  postId: string,
): Promise<PublicCommentNode[]> {
  const rows = await db
    .select({
      id: comments.id,
      parentId: comments.parentId,
      authorName: comments.authorName,
      body: comments.body,
      createdAt: comments.createdAt,
    })
    .from(comments)
    .where(
      and(
        eq(comments.siteId, siteId),
        eq(comments.postId, postId),
        eq(comments.status, "approved"),
        isNull(comments.deletedAt),
      ),
    )
    .orderBy(asc(comments.createdAt))
    .limit(300);

  const byId = new Map<string, PublicCommentNode>();
  const roots: PublicCommentNode[] = [];

  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      parentId: row.parentId,
      authorName: row.authorName,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      replies: [],
    });
  }

  for (const row of rows) {
    const node = byId.get(row.id);
    if (!node) {
      continue;
    }
    if (row.parentId) {
      const parent = byId.get(row.parentId);
      if (parent) {
        parent.replies.push(node);
        continue;
      }
    }
    roots.push(node);
  }

  return roots;
}

export async function submitPublicComment(
  db: AppDb,
  params: {
    siteSlug: string;
    input: SubmitCommentInput;
    authenticatedUserId?: string | null;
  },
): Promise<{
  id: string;
  siteId: string;
  postSlug: string;
  status: CommentStatus;
}> {
  const siteRows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(
      and(
        eq(sites.slug, params.siteSlug.trim().toLowerCase()),
        isNull(sites.deletedAt),
      ),
    )
    .limit(1);

  const site = siteRows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  const postRows = await db
    .select({ id: posts.id, slug: posts.slug })
    .from(posts)
    .where(
      and(
        eq(posts.siteId, site.id),
        eq(posts.slug, params.input.postSlug.trim().toLowerCase()),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const post = postRows[0];
  if (!post) {
    throw new HttpError(404, "Post not found");
  }

  if (params.input.parentId) {
    const parentRows = await db
      .select({ id: comments.id })
      .from(comments)
      .where(
        and(
          eq(comments.id, params.input.parentId),
          eq(comments.siteId, site.id),
          eq(comments.postId, post.id),
          eq(comments.status, "approved"),
          isNull(comments.deletedAt),
        ),
      )
      .limit(1);
    if (!parentRows[0]) {
      throw new HttpError(400, "Parent comment not found");
    }
  }

  let autoApprove = false;
  if (params.authenticatedUserId) {
    const memberRows = await db
      .select({ role: siteMembers.role })
      .from(siteMembers)
      .where(
        and(
          eq(siteMembers.organizationId, site.id),
          eq(siteMembers.userId, params.authenticatedUserId),
        ),
      )
      .limit(1);
    const role = memberRows[0]?.role;
    if (role && isSiteRole(role)) {
      autoApprove = hasSitePermission(
        { siteId: site.id, userId: params.authenticatedUserId, role },
        "post:publish",
      );
    }
  }

  const spamCheck = autoApprove
    ? { isSpam: false }
    : detectCommentSpam({
        authorName: params.input.authorName,
        body: params.input.body,
        website: params.input.website,
        formLoadedAt: params.input.formLoadedAt,
      });

  const status: CommentStatus = spamCheck.isSpam
    ? "spam"
    : autoApprove
      ? "approved"
      : "pending";

  const [inserted] = await db
    .insert(comments)
    .values({
      siteId: site.id,
      postId: post.id,
      parentId: params.input.parentId ?? null,
      authorUserId: params.authenticatedUserId ?? null,
      authorName: params.input.authorName,
      authorEmail: params.input.authorEmail?.trim() || null,
      body: params.input.body,
      status,
    })
    .returning({ id: comments.id });

  if (!inserted) {
    throw new HttpError(500, "Failed to save comment");
  }

  return {
    id: inserted.id,
    siteId: site.id,
    postSlug: post.slug,
    status,
  };
}

export async function listSiteCommentsForModeration(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  statusFilter?: CommentStatus,
): Promise<{
  items: ModerationCommentItem[];
  counts: ModerationQueueCounts;
}> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "post:publish");

  const conditions = [
    eq(comments.siteId, ctx.siteId),
    isNull(comments.deletedAt),
  ];
  if (statusFilter) {
    conditions.push(eq(comments.status, statusFilter));
  }

  const [rows, countRows] = await Promise.all([
    db
      .select({
        id: comments.id,
        siteId: comments.siteId,
        postId: comments.postId,
        postTitle: posts.title,
        postSlug: posts.slug,
        parentId: comments.parentId,
        authorName: comments.authorName,
        authorEmail: comments.authorEmail,
        body: comments.body,
        status: comments.status,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .innerJoin(
        posts,
        and(eq(comments.postId, posts.id), eq(comments.siteId, posts.siteId)),
      )
      .where(and(...conditions))
      .orderBy(desc(comments.createdAt))
      .limit(100),
    db
      .select({
        status: comments.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(comments)
      .where(and(eq(comments.siteId, ctx.siteId), isNull(comments.deletedAt)))
      .groupBy(comments.status),
  ]);

  const counts: ModerationQueueCounts = {
    pending: 0,
    approved: 0,
    spam: 0,
  };
  for (const row of countRows) {
    if (row.status === "pending") counts.pending = Number(row.count);
    else if (row.status === "approved") counts.approved = Number(row.count);
    else if (row.status === "spam") counts.spam = Number(row.count);
  }

  return {
    items: rows.flatMap((row) =>
      isCommentStatus(row.status)
        ? [
            {
              ...row,
              status: row.status,
              createdAt: row.createdAt.toISOString(),
            },
          ]
        : [],
    ),
    counts,
  };
}

export async function moderateSiteComment(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  commentId: string,
  action: CommentModerationAction,
): Promise<{ commentId: string; status: string; postSlug: string }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "post:publish");

  const rows = await db
    .select({
      id: comments.id,
      postSlug: posts.slug,
      previousStatus: comments.status,
    })
    .from(comments)
    .innerJoin(
      posts,
      and(eq(comments.postId, posts.id), eq(comments.siteId, posts.siteId)),
    )
    .where(
      and(
        eq(comments.id, commentId),
        eq(comments.siteId, ctx.siteId),
        isNull(comments.deletedAt),
      ),
    )
    .limit(1);

  const target = rows[0];
  if (!target) {
    throw new HttpError(404, "Comment not found");
  }

  const now = new Date();
  return db.transaction(async (tx) => {
    if (action === "delete") {
      await tx
        .update(comments)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(eq(comments.id, commentId), eq(comments.siteId, ctx.siteId)),
        );
    } else {
      const nextStatus: CommentStatus =
        action === "approve" ? "approved" : action;
      await tx
        .update(comments)
        .set({ status: nextStatus, updatedAt: now })
        .where(
          and(eq(comments.id, commentId), eq(comments.siteId, ctx.siteId)),
        );
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: `comment.${action}`,
      targetType: "comment",
      targetId: commentId,
      metadata: { previousStatus: target.previousStatus },
    });

    return {
      commentId,
      status: action === "delete" ? "deleted" : action === "approve" ? "approved" : action,
      postSlug: target.postSlug,
    };
  });
}
