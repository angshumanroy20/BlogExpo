import "server-only";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { pageViewsDaily, posts } from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import { type AnalyticsRangeDays, getUtcDateKey } from "./validation";

export interface SiteAnalyticsSummary {
  days: AnalyticsRangeDays;
  totalViews: number;
  dailySeries: Array<{ date: string; views: number }>;
  topPosts: Array<{
    postId: string;
    title: string;
    slug: string;
    views: number;
  }>;
  topReferrers: Array<{
    host: string;
    views: number;
  }>;
}

/**
 * Records a privacy-friendly page view into a daily aggregate counter.
 * Stores ZERO cookies, ZERO IP addresses, and ZERO user-agent strings.
 */
export async function recordSitePageView(
  db: AppDb,
  params: {
    siteId: string;
    path: string;
    postSlug?: string | null;
    referrerHost: string;
    now?: Date;
  },
): Promise<void> {
  let postId: string | null = null;
  if (params.postSlug) {
    const postRows = await db
      .select({ id: posts.id })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, params.siteId),
          eq(posts.slug, params.postSlug.trim().toLowerCase()),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .limit(1);
    postId = postRows[0]?.id ?? null;
  }

  const viewDate = getUtcDateKey(params.now);

  await db
    .insert(pageViewsDaily)
    .values({
      siteId: params.siteId,
      postId,
      path: params.path,
      viewDate,
      referrerHost: params.referrerHost,
      views: 1,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        pageViewsDaily.siteId,
        pageViewsDaily.path,
        pageViewsDaily.viewDate,
        pageViewsDaily.referrerHost,
      ],
      set: {
        views: sql`${pageViewsDaily.views} + 1`,
        postId: postId ?? undefined,
        updatedAt: new Date(),
      },
    });
}

export async function getSiteAnalyticsSummary(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  days: AnalyticsRangeDays = 30,
  now: Date = new Date(),
): Promise<SiteAnalyticsSummary> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const startDateObj = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  startDateObj.setUTCDate(startDateObj.getUTCDate() - (days - 1));
  const startDate = getUtcDateKey(startDateObj);

  const [dailyRows, topPostRows, referrerRows] = await Promise.all([
    db
      .select({
        date: pageViewsDaily.viewDate,
        views: sql<number>`COALESCE(SUM(${pageViewsDaily.views}), 0)::int`,
      })
      .from(pageViewsDaily)
      .where(
        and(
          eq(pageViewsDaily.siteId, ctx.siteId),
          gte(pageViewsDaily.viewDate, startDate),
        ),
      )
      .groupBy(pageViewsDaily.viewDate)
      .orderBy(pageViewsDaily.viewDate),
    db
      .select({
        postId: posts.id,
        title: posts.title,
        slug: posts.slug,
        views: sql<number>`COALESCE(SUM(${pageViewsDaily.views}), 0)::int`,
      })
      .from(pageViewsDaily)
      .innerJoin(
        posts,
        and(
          eq(pageViewsDaily.postId, posts.id),
          eq(pageViewsDaily.siteId, posts.siteId),
          isNull(posts.deletedAt),
        ),
      )
      .where(
        and(
          eq(pageViewsDaily.siteId, ctx.siteId),
          gte(pageViewsDaily.viewDate, startDate),
        ),
      )
      .groupBy(posts.id, posts.title, posts.slug)
      .orderBy(desc(sql`SUM(${pageViewsDaily.views})`))
      .limit(10),
    db
      .select({
        host: pageViewsDaily.referrerHost,
        views: sql<number>`COALESCE(SUM(${pageViewsDaily.views}), 0)::int`,
      })
      .from(pageViewsDaily)
      .where(
        and(
          eq(pageViewsDaily.siteId, ctx.siteId),
          gte(pageViewsDaily.viewDate, startDate),
        ),
      )
      .groupBy(pageViewsDaily.referrerHost)
      .orderBy(desc(sql`SUM(${pageViewsDaily.views})`))
      .limit(10),
  ]);

  const byDate = new Map<string, number>();
  let totalViews = 0;
  for (const row of dailyRows) {
    const count = Number(row.views);
    byDate.set(row.date, count);
    totalViews += count;
  }

  const dailySeries: Array<{ date: string; views: number }> = [];
  for (let i = 0; i < days; i += 1) {
    const cursor = new Date(startDateObj.getTime());
    cursor.setUTCDate(startDateObj.getUTCDate() + i);
    const key = getUtcDateKey(cursor);
    dailySeries.push({ date: key, views: byDate.get(key) ?? 0 });
  }

  return {
    days,
    totalViews,
    dailySeries,
    topPosts: topPostRows.map((row) => ({
      ...row,
      views: Number(row.views),
    })),
    topReferrers: referrerRows.map((row) => ({
      host: row.host || "Direct / None",
      views: Number(row.views),
    })),
  };
}
