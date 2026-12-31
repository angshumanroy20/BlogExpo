import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MembershipActions } from "@/components/public/membership-actions";
import { getDb } from "@/db";
import { getEnv, isStripeConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import {
  getReaderSiteMembership,
  getSiteMembershipPlanForPublic,
} from "@/lib/memberships/repository";
import { formatMembershipPrice } from "@/lib/memberships/validation";
import { getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Membership",
  robots: { index: false, follow: true },
};

interface MembershipPageProps {
  params: Promise<{ siteSlug: string }>;
  searchParams: Promise<{ status?: string }>;
}

async function MembershipContent({
  params,
  searchParams,
}: MembershipPageProps) {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }

  const sp = await searchParams;
  const env = getEnv();
  const stripeReady = isStripeConfigured(env);
  const db = getDb();
  const [plan, session] = await Promise.all([
    getSiteMembershipPlanForPublic(db, site.id),
    getServerSession(),
  ]);

  const membership = session?.user.id
    ? await getReaderSiteMembership(db, site.id, session.user.id)
    : null;
  const appSignInUrl = `${env.APP_URL.replace(/\/+$/, "")}/sign-in`;

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <header className="space-y-2 border-b border-border pb-6">
        <h1 className="text-3xl font-semibold tracking-tight">
          {site.name} Membership
        </h1>
        <p className="text-sm opacity-75">
          Support independent writing and unlock members-only issues.
        </p>
      </header>

      {sp.status === "success" ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-600/40 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300"
        >
          Checkout completed! Your membership activates automatically as soon as
          Stripe confirms your payment webhook.
        </div>
      ) : sp.status === "canceled" ? (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/60 p-4 text-sm"
        >
          Checkout was canceled. You were not charged.
        </div>
      ) : null}

      {!plan ? (
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Paid memberships are not open on {site.name} yet.
        </div>
      ) : (
        <div className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{plan.name}</h2>
            <p className="text-2xl font-bold tracking-tight">
              {formatMembershipPrice(
                plan.priceCents,
                plan.currency,
                plan.interval,
              )}
            </p>
            {plan.description ? (
              <p className="text-sm text-muted-foreground">
                {plan.description}
              </p>
            ) : null}
          </div>

          {!stripeReady ? (
            <p className="text-xs text-muted-foreground">
              Billing is not configured on this server yet.
            </p>
          ) : !session?.user.id ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Sign in to your reader account to subscribe or manage your
                membership.
              </p>
              <a
                href={appSignInUrl}
                className="inline-flex rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
              >
                Sign in to subscribe
              </a>
            </div>
          ) : membership?.isEntitled ? (
            <div className="space-y-3">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                Active membership ({membership.status})
                {membership.currentPeriodEnd
                  ? ` · renews ${new Date(membership.currentPeriodEnd).toLocaleDateString("en-US")}`
                  : ""}
              </p>
              {membership.hasCustomerId ? (
                <MembershipActions mode="portal" label="Manage billing" />
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <MembershipActions mode="checkout" label="Become a paid member" />
              {membership?.hasCustomerId ? (
                <MembershipActions mode="portal" label="Manage billing" />
              ) : null}
            </div>
          )}
        </div>
      )}

      <p className="text-xs opacity-70">
        <Link href="/" className="underline underline-offset-4">
          ← Back to {site.name}
        </Link>
      </p>
    </div>
  );
}

export default function MembershipPage(props: MembershipPageProps) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MembershipContent {...props} />
    </Suspense>
  );
}
