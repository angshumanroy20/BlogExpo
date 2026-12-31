import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { getCachedPublicSite } from "@/lib/public/queries";
import { searchPublicSitePosts } from "@/lib/search/repository";
import { siteSlugSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Search",
  robots: { index: false, follow: true },
};

interface PublicSearchPageProps {
  params: Promise<{ siteSlug: string }>;
  searchParams: Promise<{ q?: string }>;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) {
    return "";
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

async function PublicSearchContent({
  params,
  searchParams,
}: PublicSearchPageProps) {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }

  const sp = await searchParams;
  const query = (sp.q ?? "").trim().slice(0, 120);
  const results = query
    ? await searchPublicSitePosts(getDb(), site.id, query, 20)
    : [];

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header className="space-y-2 border-b border-border pb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Search</h1>
        <p className="text-sm opacity-75">
          Search published articles on {site.name}.
        </p>
      </header>

      <form action="/search" method="GET" role="search" className="flex gap-2">
        <label htmlFor="public-search-q" className="sr-only">
          Search articles
        </label>
        <input
          id="public-search-q"
          name="q"
          type="search"
          defaultValue={query}
          maxLength={120}
          placeholder="Search posts..."
          className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
        <button
          type="submit"
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
        >
          Search
        </button>
      </form>

      {!query ? (
        <p className="text-sm opacity-70">
          Enter a keyword above to search published posts.
        </p>
      ) : results.length === 0 ? (
        <p className="text-sm opacity-75">
          No published posts matched{" "}
          <span className="font-medium">&ldquo;{query}&rdquo;</span>.
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs opacity-70">
            {results.length} {results.length === 1 ? "result" : "results"} for{" "}
            <span className="font-medium">&ldquo;{query}&rdquo;</span>
          </p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {results.map((item) => {
              const dateLabel = formatDate(item.publishedAt);
              return (
                <li key={item.id} className="space-y-1.5 p-5">
                  <h2 className="text-lg font-semibold tracking-tight">
                    <Link
                      href={`/${item.slug}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {item.title}
                    </Link>
                  </h2>
                  {item.excerpt ? (
                    <p className="text-sm leading-6 opacity-80">
                      {item.excerpt}
                    </p>
                  ) : null}
                  <p className="text-xs opacity-65">
                    {item.authorName}
                    {dateLabel ? ` · ${dateLabel}` : ""} ·{" "}
                    {item.readingTimeMinutes} min read
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function PublicSearchPage(props: PublicSearchPageProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Searching...</p>
      }
    >
      <PublicSearchContent {...props} />
    </Suspense>
  );
}
