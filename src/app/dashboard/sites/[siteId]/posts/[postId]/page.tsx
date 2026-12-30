import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostEditorForm } from "@/components/posts/post-editor-form";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { getSitePostById } from "@/lib/posts/repository";
import { postIdSchema } from "@/lib/posts/validation";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Edit post — BlogExpo",
};

interface EditPostPageProps {
  params: Promise<{ siteId: string; postId: string }>;
}

async function EditPostContent({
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

  const db = getDb();
  let site;
  let post;
  try {
    site = await getSiteDetailsForMember(
      db,
      parsedSiteId.data,
      session.user.id,
    );
    post = await getSitePostById(
      db,
      site.id,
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

  const ctx = {
    userId: session.user.id,
    siteId: site.id,
    role: site.role,
  };
  const resource = {
    ownerUserId: post.authorId ?? undefined,
    isDraft: post.status === "draft",
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b border-border pb-4">
        <Link
          href={`/dashboard/sites/${site.id}/posts`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Back to posts
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Edit post</h1>
      </header>
      <PostEditorForm
        mode="edit"
        siteId={site.id}
        postId={post.id}
        initialTitle={post.title}
        initialSlug={post.slug}
        initialExcerpt={post.excerpt ?? ""}
        initialContentJson={post.contentJson}
        initialCoverImageUrl={post.coverImageUrl ?? ""}
        initialCoverImageAlt={post.coverImageAlt ?? ""}
        initialSeoTitle={post.seoTitle ?? ""}
        initialSeoDescription={post.seoDescription ?? ""}
        initialStatus={post.status}
        initialUpdatedAt={post.updatedAt.toISOString()}
        canEdit={hasSitePermission(ctx, "post:update", resource)}
        canPublish={hasSitePermission(ctx, "post:publish")}
        canSubmitReview={hasSitePermission(ctx, "post:submit_review", resource)}
        canDelete={hasSitePermission(ctx, "post:delete", resource)}
      />
    </div>
  );
}

export default function EditPostPage({ params }: EditPostPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading post...</p>
        }
      >
        <EditPostContent params={params} />
      </Suspense>
    </main>
  );
}
