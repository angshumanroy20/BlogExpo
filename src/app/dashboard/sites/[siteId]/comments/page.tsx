import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CommentsModerator } from "@/components/dashboard/comments-moderator";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { listSiteCommentsForModeration } from "@/lib/comments/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Comments — BlogExpo",
};

interface CommentsPageProps {
  params: Promise<{ siteId: string }>;
}

async function CommentsPageContent({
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
  try {
    site = await getSiteDetailsForMember(db, parsedId.data, session.user.id);
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  const canModerate = hasSitePermission(
    { userId: session.user.id, siteId: site.id, role: site.role },
    "post:publish",
  );

  if (!canModerate) {
    return (
      <div className="space-y-6">
        <header className="space-y-1 border-b border-border pb-6">
          <Link
            href={`/dashboard/sites/${site.id}`}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← {site.name}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Comments</h1>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>Editor permission required</CardTitle>
            <CardDescription>
              Only owners, admins, and editors can moderate comments on this site.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const queue = await listSiteCommentsForModeration(
    db,
    site.id,
    session.user.id,
    "pending",
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b border-border pb-6">
        <Link
          href={`/dashboard/sites/${site.id}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← {site.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Comments</h1>
        <p className="text-sm text-muted-foreground">
          Review reader comments, approve replies, and filter spam.
        </p>
      </header>

      <CommentsModerator
        siteId={site.id}
        initialStatus="pending"
        initialItems={queue.items}
        initialCounts={queue.counts}
      />
    </div>
  );
}

export default function CommentsPage({ params }: CommentsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading comments...</p>
        }
      >
        <CommentsPageContent params={params} />
      </Suspense>
    </main>
  );
}
