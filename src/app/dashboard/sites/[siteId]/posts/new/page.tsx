import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostEditorForm } from "@/components/posts/post-editor-form";
import { getDb } from "@/db";
import { getEnv, isS3Configured } from "@/env";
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
    <PostEditorForm
      mode="create"
      siteId={site.id}
      canEdit
      s3Configured={isS3Configured(getEnv())}
    />
  );
}

export default function NewPostPage({ params }: NewPostPageProps) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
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
