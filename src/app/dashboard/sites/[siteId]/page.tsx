import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SiteSettingsForm } from "@/components/dashboard/site-settings-form";
import { TeamManager } from "@/components/dashboard/team-manager";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import {
  getSiteDetailsForMember,
  listPendingSiteInvitations,
  listSiteAuditLogs,
  listSiteMembers,
} from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Site settings — BlogExpo",
};

interface SiteDetailPageProps {
  params: Promise<{ siteId: string }>;
}

async function SiteDetailContent({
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

  const ctx = {
    userId: session.user.id,
    siteId: site.id,
    role: site.role,
  };
  const canEditSettings = hasSitePermission(ctx, "site:update_settings");
  const canViewAuditLogs = hasSitePermission(ctx, "site:view_audit_log");
  const canInvite = hasSitePermission(ctx, "member:invite");
  const canModerateComments = hasSitePermission(ctx, "post:publish");

  const [members, invitations, logs] = await Promise.all([
    listSiteMembers(db, site.id, session.user.id),
    canInvite
      ? listPendingSiteInvitations(db, site.id, session.user.id)
      : Promise.resolve([]),
    canViewAuditLogs
      ? listSiteAuditLogs(db, site.id, session.user.id, 20)
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1">
          <Link
            href="/dashboard"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← All sites
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {site.name}
            </h1>
            <Badge variant="secondary" className="capitalize">
              {site.role}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{site.slug}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/dashboard/sites/${site.id}/posts/new`}
            className={buttonVariants({ size: "sm" })}
          >
            New post
          </Link>
          <Link
            href={`/dashboard/sites/${site.id}/posts`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Manage posts
          </Link>
          {canModerateComments ? (
            <>
              <Link
                href={`/dashboard/sites/${site.id}/comments`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Comments
              </Link>
              <Link
                href={`/dashboard/sites/${site.id}/newsletter`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Newsletter
              </Link>
            </>
          ) : null}
          <Link
            href={`/dashboard/sites/${site.id}/analytics`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Analytics
          </Link>
          {canEditSettings ? (
            <>
              <Link
                href={`/dashboard/sites/${site.id}/memberships`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Memberships
              </Link>
              <Link
                href={`/dashboard/sites/${site.id}/import-export`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Import / Export
              </Link>
            </>
          ) : null}
          <Link
            href={`/dashboard/sites/${site.id}/media`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Media
          </Link>
          <Link
            href={`/dashboard/sites/${site.id}/theme`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Theme
          </Link>
          <Link
            href={`/dashboard/sites/${site.id}/domains`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Domains
          </Link>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Switch site
          </Link>
        </div>
      </header>

      <SiteSettingsForm
        siteId={site.id}
        initialName={site.name}
        initialTagline={site.tagline ?? ""}
        initialAccentColor={site.accentColor ?? "#18181b"}
        canEdit={canEditSettings}
      />

      <TeamManager
        siteId={site.id}
        actorRole={site.role}
        members={members}
        invitations={invitations}
      />

      {canViewAuditLogs ? (
        <Card>
          <CardHeader>
            <CardTitle>Audit log</CardTitle>
            <CardDescription>
              Recent site membership and settings events.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {logs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No events yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
                  >
                    <span className="font-mono text-xs">{entry.action}</span>
                    <span className="text-xs text-muted-foreground">
                      {entry.createdAt.toISOString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export default function SiteDetailPage({ params }: SiteDetailPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading site...</p>
        }
      >
        <SiteDetailContent params={params} />
      </Suspense>
    </main>
  );
}
