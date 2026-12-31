import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { NewsletterManager } from "@/components/dashboard/newsletter-manager";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { getSiteNewsletterOverview } from "@/lib/newsletter/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Newsletter — BlogExpo",
};

interface NewsletterPageProps {
  params: Promise<{ siteId: string }>;
}

async function NewsletterPageContent({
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

  const canManage = hasSitePermission(
    { userId: session.user.id, siteId: site.id, role: site.role },
    "post:publish",
  );
  if (!canManage) {
    return (
      <div className="space-y-6">
        <header className="space-y-1 border-b border-border pb-6">
          <Link
            href={`/dashboard/sites/${site.id}`}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← {site.name}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Newsletter</h1>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>Editor permission required</CardTitle>
            <CardDescription>
              Only owners, admins, and editors can manage newsletters.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const overview = await getSiteNewsletterOverview(
    db,
    site.id,
    session.user.id,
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
        <h1 className="text-2xl font-semibold tracking-tight">Newsletter</h1>
        <p className="text-sm text-muted-foreground">
          Manage double opt-in subscribers and send published posts once via
          idempotent background delivery.
        </p>
      </header>

      <NewsletterManager siteId={site.id} initialData={overview} />
    </div>
  );
}

export default function NewsletterPage({ params }: NewsletterPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading newsletter...</p>
        }
      >
        <NewsletterPageContent params={params} />
      </Suspense>
    </main>
  );
}
