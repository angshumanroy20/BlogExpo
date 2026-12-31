import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostEditorForm } from "@/components/posts/post-editor-form";
import { getDb } from "@/db";
import { getEnv, isS3Configured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { getSitePostById, listPostTags } from "@/lib/posts/repository";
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
  let tags;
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
    tags = await listPostTags(db, site.id, session.user.id, post.id);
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
    <PostEditorForm
      mode="edit"
      siteId={site.id}
      postId={post.id}
      initialTitle={post.title}
      initialSlug={post.slug}
      initialExcerpt={post.excerpt ?? ""}
      initialContentJson={post.contentJson}
      initialCoverMediaId={post.coverMediaId ?? undefined}
      initialCoverImageUrl={post.coverImageUrl ?? ""}
      initialCoverImageAlt={post.coverImageAlt ?? ""}
      s3Configured={isS3Configured(getEnv())}
      initialSeoTitle={post.seoTitle ?? ""}
      initialSeoDescription={post.seoDescription ?? ""}
      initialCanonicalUrl={post.canonicalUrl ?? ""}
      initialNoIndex={post.noIndex}
      initialIsPaid={post.isPaid}
      initialTags={tags.map((tag) => tag.name)}
      initialStatus={post.status}
      initialScheduledAt={post.scheduledAt?.toISOString()}
      initialUpdatedAt={post.updatedAt.toISOString()}
      canEdit={hasSitePermission(ctx, "post:update", resource)}
      canPublish={hasSitePermission(ctx, "post:publish")}
      canSubmitReview={hasSitePermission(ctx, "post:submit_review", resource)}
      canDelete={hasSitePermission(ctx, "post:delete", resource)}
    />
  );
}

export default function EditPostPage({ params }: EditPostPageProps) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <Suspense
        fallback={
          <p className="py-12 text-sm text-muted-foreground">Loading post...</p>
        }
      >
        <EditPostContent params={params} />
      </Suspense>
    </main>
  );
}
