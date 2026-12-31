import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { getSiteAnalyticsSummary } from "@/lib/analytics/repository";
import {
  ANALYTICS_RANGES,
  parseAnalyticsRangeDays,
} from "@/lib/analytics/validation";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError } from "@/lib/authz";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Analytics — BlogExpo",
};

interface AnalyticsPageProps {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}

async function AnalyticsPageContent({
  params,
  searchParams,
}: AnalyticsPageProps) {
  const { siteId } = await params;
  const sp = await searchParams;
  const days = parseAnalyticsRangeDays(sp.days);

  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }

  const parsedId = siteIdSchema.safeParse(siteId);
  if (!parsedId.success) {
    notFound();
  }

  const db = getDb();
  let site;
  let summary;
  try {
    site = await getSiteDetailsForMember(db, parsedId.data, session.user.id);
    summary = await getSiteAnalyticsSummary(
      db,
      site.id,
      session.user.id,
      days,
    );
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  const maxDaily = Math.max(
    1,
    ...summary.dailySeries.map((bucket) => bucket.views),
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1">
          <Link
            href={`/dashboard/sites/${site.id}`}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← {site.name}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
          <p className="text-sm text-muted-foreground">
            Privacy-friendly aggregated counts — zero tracking cookies, zero IP
            addresses stored.
          </p>
        </div>

        <nav aria-label="Analytics range" className="flex items-center gap-1.5">
          {ANALYTICS_RANGES.map((option) => (
            <Link
              key={option}
              href={`/dashboard/sites/${site.id}/analytics?days=${option}`}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                option === days
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {option}d
            </Link>
          ))}
        </nav>
      </header>

      <section className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">
              Total views (last {days} days)
            </p>
            <p className="text-3xl font-semibold tracking-tight">
              {summary.totalViews.toLocaleString()}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Honors DNT &amp; Sec-GPC headers
          </p>
        </div>

        <div
          aria-label="Daily page views chart"
          className="flex h-28 items-end gap-1 pt-2"
        >
          {summary.dailySeries.map((bucket) => {
            const pct = Math.max(
              bucket.views > 0 ? 6 : 2,
              Math.round((bucket.views / maxDaily) * 100),
            );
            return (
              <div
                key={bucket.date}
                title={`${bucket.date}: ${bucket.views} views`}
                className="flex-1 rounded-t-xs bg-foreground/80 transition-opacity hover:opacity-100"
                style={{
                  height: `${pct}%`,
                  opacity: bucket.views > 0 ? 0.85 : 0.15,
                }}
              />
            );
          })}
        </div>
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>{summary.dailySeries[0]?.date}</span>
          <span>
            {summary.dailySeries[summary.dailySeries.length - 1]?.date}
          </span>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="text-base font-semibold">Top posts</h2>
          {summary.topPosts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No post views yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {summary.topPosts.map((post) => (
                <li
                  key={post.postId}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <Link
                    href={`/dashboard/sites/${site.id}/posts/${post.postId}`}
                    className="truncate font-medium underline-offset-4 hover:underline"
                  >
                    {post.title}
                  </Link>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {post.views.toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="text-base font-semibold">Top referrers</h2>
          {summary.topReferrers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No referrers yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {summary.topReferrers.map((ref) => (
                <li
                  key={ref.host}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="truncate font-medium">{ref.host}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {ref.views.toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default function AnalyticsPage(props: AnalyticsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading analytics...</p>
        }
      >
        <AnalyticsPageContent {...props} />
      </Suspense>
    </main>
  );
}
