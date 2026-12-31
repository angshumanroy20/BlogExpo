import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError } from "@/lib/authz";
import { listSitePosts } from "@/lib/posts/repository";
import {
  isPostStatus,
  POST_STATUSES,
  type PostStatus,
} from "@/lib/posts/validation";
import { searchDashboardSitePosts } from "@/lib/search/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Posts — BlogExpo",
};

interface PostsPageProps {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ q?: string; status?: string }>;
}

async function PostsListContent({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const query = (sp.q ?? "").trim().slice(0, 120);
  const rawStatus = (sp.status ?? "").trim();
  const statusFilter: PostStatus | undefined = isPostStatus(rawStatus)
    ? rawStatus
    : undefined;

  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }

  const parsedSiteId = siteIdSchema.safeParse(siteId);
  if (!parsedSiteId.success) {
    notFound();
  }

  const db = getDb();
  let site;
  try {
    site = await getSiteDetailsForMember(
      db,
      parsedSiteId.data,
      session.user.id,
    );
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  const posts = query
    ? await searchDashboardSitePosts(
        db,
        site.id,
        session.user.id,
        query,
        statusFilter,
      )
    : (await listSitePosts(db, site.id, session.user.id)).filter(
        (post) => !statusFilter || post.status === statusFilter,
      );

  const isFiltered = Boolean(query || statusFilter);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1">
          <Link
            href={`/dashboard/sites/${site.id}`}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← {site.name}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Posts</h1>
        </div>
        <Link
          href={`/dashboard/sites/${site.id}/posts/new`}
          className={buttonVariants({ size: "sm" })}
        >
          New post
        </Link>
      </header>

      <form
        method="GET"
        action={`/dashboard/sites/${site.id}/posts`}
        role="search"
        className="flex flex-wrap items-center gap-2"
      >
        <label htmlFor="dashboard-posts-search" className="sr-only">
          Search posts
        </label>
        <input
          id="dashboard-posts-search"
          name="q"
          type="search"
          defaultValue={query}
          maxLength={120}
          placeholder="Search posts by title, excerpt, or content..."
          className="min-w-[220px] flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
        <label htmlFor="dashboard-posts-status" className="sr-only">
          Filter by status
        </label>
        <select
          id="dashboard-posts-status"
          name="status"
          defaultValue={statusFilter ?? ""}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-sm capitalize focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <option value="">All statuses</option>
          {POST_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status.replace("_", " ")}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Search
        </button>
        {isFiltered ? (
          <Link
            href={`/dashboard/sites/${site.id}/posts`}
            className="px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Clear
          </Link>
        ) : null}
      </form>

      {posts.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {isFiltered ? "No matching posts" : "No posts yet"}
            </CardTitle>
            <CardDescription>
              {isFiltered
                ? "Try a different keyword or status filter."
                : "Start a draft in the editor and publish when ready."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {posts.map((post) => (
            <li
              key={post.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="space-y-0.5">
                <Link
                  href={`/dashboard/sites/${site.id}/posts/${post.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {post.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {post.authorName} · {post.readingTimeMinutes} min read · /{post.slug}
                </p>
              </div>
              <Badge variant="secondary" className="capitalize">
                {post.status.replace("_", " ")}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PostsPage({ params, searchParams }: PostsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading posts...</p>
        }
      >
        <PostsListContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
