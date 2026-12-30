import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostContentRenderer } from "@/components/posts/post-content-renderer";
import { Badge } from "@/components/ui/badge";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { getSitePostById } from "@/lib/posts/repository";
import { postIdSchema } from "@/lib/posts/validation";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Preview post — BlogExpo",
  robots: { index: false, follow: false },
};

interface PreviewPostPageProps {
  params: Promise<{ siteId: string; postId: string }>;
}

async function PreviewContent({
  params,
}: {
  params: Promise<{ siteId: string; postId: string }>;
}) {
  const { siteId, postId } = await params;
  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }

  const parsedSiteId = siteIdSchema.safeParse(siteId);
  const parsedPostId = postIdSchema.safeParse(postId);
  if (!parsedSiteId.success || !parsedPostId.success) {
    notFound();
  }

  let post;
  try {
    post = await getSitePostById(
      getDb(),
      parsedSiteId.data,
      session.user.id,
      parsedPostId.data,
    );
  } catch (error) {
    if (
      (error instanceof AuthorizationError && error.status === 403) ||
      (error instanceof HttpError && error.status === 404)
    ) {
      notFound();
    }
    throw error;
  }

  return (
    <article className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <Link
          href={`/dashboard/sites/${parsedSiteId.data}/posts/${post.id}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Back to editor
        </Link>
        <Badge variant="outline" className="capitalize">
          Preview · {post.status.replace("_", " ")}
        </Badge>
      </div>

      <header className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight">{post.title}</h1>
        {post.excerpt ? (
          <p className="text-lg text-muted-foreground">{post.excerpt}</p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {post.authorName} · {post.readingTimeMinutes} min read
        </p>
      </header>

      {post.coverImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.coverImageUrl}
          alt={post.coverImageAlt ?? ""}
          className="h-auto w-full rounded-lg border border-border"
        />
      ) : null}

      <PostContentRenderer doc={post.contentJson} />
    </article>
  );
}

export default function PreviewPostPage({ params }: PreviewPostPageProps) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading preview...</p>
        }
      >
        <PreviewContent params={params} />
      </Suspense>
    </main>
  );
}
