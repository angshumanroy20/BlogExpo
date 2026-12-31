import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { posts, user } from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { isPostStatus, type PostStatus } from "@/lib/posts/validation";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";

export const searchQuerySchema = z
  .object({
    q: z.string().trim().max(120, "Search query is too long").default(""),
    limit: z.coerce.number().int().min(1).max(30).default(20),
  })
  .strict();

export interface PublicSearchResultItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  authorId: string | null;
  authorName: string;
  readingTimeMinutes: number;
  publishedAt: string;
  rank: number;
}

export interface DashboardSearchResultItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  status: PostStatus;
  authorName: string;
  readingTimeMinutes: number;
  updatedAt: string;
  rank: number;
}

const DELETED_AUTHOR_LABEL = "Deleted author";

function buildPublicWeightedVectorSql() {
  // Never index the gated body of paid posts into public search so readers
  // cannot probe paywalled content via search queries.
  return sql`(
    setweight(to_tsvector('english', coalesce(${posts.title}, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(${posts.excerpt}, '')), 'B') ||
    CASE WHEN ${posts.isPaid} THEN to_tsvector('english', '')
         ELSE setweight(to_tsvector('english', coalesce(${posts.contentJson}::text, '')), 'C')
    END
  )`;
}

function buildWeightedVectorSql() {
  return sql`(
    setweight(to_tsvector('english', coalesce(${posts.title}, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(${posts.excerpt}, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(${posts.contentJson}::text, '')), 'C')
  )`;
}

/**
 * Public full-text search across a single tenant site.
 * Hard-filters `site_id`, `status = 'published'`, and `deleted_at IS NULL` so
 * drafts, in-review, scheduled, archived, or other-tenant posts NEVER appear.
 */
export async function searchPublicSitePosts(
  db: AppDb,
  siteId: string,
  rawQuery: string,
  limit = 20,
): Promise<PublicSearchResultItem[]> {
  const q = rawQuery.trim().slice(0, 120);
  if (!q) {
    return [];
  }
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 30);
  const tsv = buildPublicWeightedVectorSql();
  const tsq = sql`websearch_to_tsquery('english', ${q})`;
  const rankExpr = sql<number>`ts_rank(${tsv}, ${tsq})`;

  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      authorId: posts.authorId,
      authorName: user.name,
      readingTimeMinutes: posts.readingTimeMinutes,
      publishedAt: posts.publishedAt,
      rank: rankExpr,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
        sql`${tsv} @@ ${tsq}`,
      ),
    )
    .orderBy(desc(rankExpr), desc(posts.publishedAt))
    .limit(safeLimit);

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    authorId: row.authorId,
    authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
    readingTimeMinutes: row.readingTimeMinutes,
    publishedAt: (row.publishedAt ?? new Date(0)).toISOString(),
    rank: Number(row.rank),
  }));
}

/**
 * Authenticated dashboard full-text search scoped by `site_id` and role.
 * Authors may only search their own posts.
 */
export async function searchDashboardSitePosts(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  rawQuery: string,
  statusFilter?: PostStatus,
  limit = 30,
): Promise<DashboardSearchResultItem[]> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const q = rawQuery.trim().slice(0, 120);
  if (!q) {
    return [];
  }
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const tsv = buildWeightedVectorSql();
  const tsq = sql`websearch_to_tsquery('english', ${q})`;
  const rankExpr = sql<number>`ts_rank(${tsv}, ${tsq})`;

  const conditions = [
    eq(posts.siteId, ctx.siteId),
    isNull(posts.deletedAt),
    sql`${tsv} @@ ${tsq}`,
  ];
  if (ctx.role === "author") {
    conditions.push(eq(posts.authorId, ctx.userId));
  }
  if (statusFilter) {
    conditions.push(eq(posts.status, statusFilter));
  }

  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      status: posts.status,
      authorName: user.name,
      readingTimeMinutes: posts.readingTimeMinutes,
      updatedAt: posts.updatedAt,
      rank: rankExpr,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(and(...conditions))
    .orderBy(desc(rankExpr), desc(posts.updatedAt))
    .limit(safeLimit);

  return rows.flatMap((row) =>
    isPostStatus(row.status)
      ? [
          {
            id: row.id,
            title: row.title,
            slug: row.slug,
            excerpt: row.excerpt,
            status: row.status,
            authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
            readingTimeMinutes: row.readingTimeMinutes,
            updatedAt: row.updatedAt.toISOString(),
            rank: Number(row.rank),
          },
        ]
      : [],
  );
}
