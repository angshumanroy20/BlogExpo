import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { DomainsManager } from "@/components/dashboard/domains-manager";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { listSiteDomains } from "@/lib/domains/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Custom domains — BlogExpo",
};

interface DomainsPageProps {
  params: Promise<{ siteId: string }>;
}

async function DomainsPageContent({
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
  let data;
  try {
    site = await getSiteDetailsForMember(db, parsedId.data, session.user.id);
    data = await listSiteDomains(db, site.id, session.user.id);
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  const canManage = hasSitePermission(
    { userId: session.user.id, siteId: site.id, role: site.role },
    "site:update_settings",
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
        <h1 className="text-2xl font-semibold tracking-tight">Custom domains</h1>
        <p className="text-sm text-muted-foreground">
          Connect your own domain with DNS TXT ownership verification and automatic SSL via your host API.
        </p>
      </header>

      <DomainsManager
        siteId={site.id}
        canManage={canManage}
        activeProvider={data.activeProvider}
        initialDomains={data.domains}
      />
    </div>
  );
}

export default function DomainsPage({ params }: DomainsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading domains...</p>
        }
      >
        <DomainsPageContent params={params} />
      </Suspense>
    </main>
  );
}
