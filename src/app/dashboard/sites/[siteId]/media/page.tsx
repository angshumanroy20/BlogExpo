import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { MediaLibrary } from "@/components/media/media-library";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import { getEnv, isS3Configured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError } from "@/lib/authz";
import { listSiteMedia } from "@/lib/media/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Media library — BlogExpo",
};

interface MediaPageProps {
  params: Promise<{ siteId: string }>;
}

async function MediaPageContent({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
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
  let initial;
  try {
    site = await getSiteDetailsForMember(db, parsedId.data, session.user.id);
    initial = await listSiteMedia(db, site.id, session.user.id, {
      limit: 24,
      offset: 0,
    });
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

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
          <h1 className="text-2xl font-semibold tracking-tight">
            Media library
          </h1>
          <p className="text-sm text-muted-foreground">
            Upload images directly to S3-compatible storage with server-side validation, metadata stripping, and responsive WebP sizes.
          </p>
        </div>
        <Link
          href={`/dashboard/sites/${site.id}/posts`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Manage posts
        </Link>
      </header>

      <MediaLibrary
        siteId={site.id}
        actorRole={site.role}
        actorUserId={session.user.id}
        s3Configured={isS3Configured(getEnv())}
        initialItems={initial.items}
        initialUsage={initial.usage}
      />
    </div>
  );
}

export default function MediaPage({ params }: MediaPageProps) {
  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading media library...</p>
        }
      >
        <MediaPageContent params={params} />
      </Suspense>
    </main>
  );
}
