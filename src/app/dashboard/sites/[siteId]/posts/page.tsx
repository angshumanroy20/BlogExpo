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
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Posts — BlogExpo",
};

interface PostsPageProps {
  params: Promise<{ siteId: string }>;
}

async function PostsListContent({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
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

  const posts = await listSitePosts(db, site.id, session.user.id);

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

      {posts.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No posts yet</CardTitle>
            <CardDescription>
              Start a draft in the editor and publish when ready.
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

export default function PostsPage({ params }: PostsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading posts...</p>
        }
      >
        <PostsListContent params={params} />
      </Suspense>
    </main>
  );
}
