import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostEditorForm } from "@/components/posts/post-editor-form";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError } from "@/lib/authz";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "New post — BlogExpo",
};

interface NewPostPageProps {
  params: Promise<{ siteId: string }>;
}

async function NewPostContent({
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

  let site;
  try {
    site = await getSiteDetailsForMember(
      getDb(),
      parsedSiteId.data,
      session.user.id,
    );
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b border-border pb-4">
        <Link
          href={`/dashboard/sites/${site.id}/posts`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Back to posts
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New post</h1>
      </header>
      <PostEditorForm mode="create" siteId={site.id} canEdit />
    </div>
  );
}

export default function NewPostPage({ params }: NewPostPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading editor...</p>
        }
      >
        <NewPostContent params={params} />
      </Suspense>
    </main>
  );
}
