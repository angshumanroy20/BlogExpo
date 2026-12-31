import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { MembershipsManager } from "@/components/dashboard/memberships-manager";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getEnv, isRazorpayConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { getSiteMembershipsDashboard } from "@/lib/memberships/repository";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Memberships — BlogExpo",
};

interface MembershipsPageProps {
  params: Promise<{ siteId: string }>;
}

async function MembershipsPageContent({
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
    "site:update_settings",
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
          <h1 className="text-2xl font-semibold tracking-tight">Memberships</h1>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>Admin permission required</CardTitle>
            <CardDescription>
              Only site owners and admins can configure paid memberships.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const data = await getSiteMembershipsDashboard(db, site.id, session.user.id);

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b border-border pb-6">
        <Link
          href={`/dashboard/sites/${site.id}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← {site.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Memberships</h1>
        <p className="text-sm text-muted-foreground">
          Configure Razorpay paid tiers (India UPI AutoPay + international
          cards) and review active members synced via verified webhooks.
        </p>
      </header>

      <MembershipsManager
        siteId={site.id}
        razorpayConfigured={isRazorpayConfigured(getEnv())}
        initialData={data}
      />
    </div>
  );
}

export default function MembershipsPage({ params }: MembershipsPageProps) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading memberships...</p>
        }
      >
        <MembershipsPageContent params={params} />
      </Suspense>
    </main>
  );
}
