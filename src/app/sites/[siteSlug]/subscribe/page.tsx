import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SubscribeForm } from "@/components/public/subscribe-form";
import { getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

export const metadata: Metadata = {
  title: "Subscribe",
  robots: { index: false, follow: true },
};

interface SubscribePageProps {
  params: Promise<{ siteSlug: string }>;
  searchParams: Promise<{ status?: string }>;
}

async function SubscribeContent({
  params,
  searchParams,
}: SubscribePageProps) {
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
  const status = sp.status;

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <header className="space-y-2 border-b border-border pb-6">
        <h1 className="text-3xl font-semibold tracking-tight">
          Subscribe to {site.name}
        </h1>
        <p className="text-sm opacity-75">
          Get new posts by email. Double opt-in keeps your inbox clean, and every
          issue includes one-click unsubscribe.
        </p>
      </header>

      {status === "confirmed" ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-600/40 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300"
        >
          Your email subscription is confirmed. Thanks for reading!
        </div>
      ) : status === "unsubscribed" ? (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/60 p-4 text-sm"
        >
          You have been unsubscribed from {site.name}. You can re-subscribe at
          any time below.
        </div>
      ) : status === "invalid" ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          That confirmation or unsubscribe link is invalid or has already been
          used.
        </div>
      ) : null}

      <SubscribeForm />

      <p className="text-xs opacity-70">
        <Link href="/" className="underline underline-offset-4">
          ← Back to {site.name}
        </Link>
      </p>
    </div>
  );
}

export default function SubscribePage(props: SubscribePageProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Loading...</p>
      }
    >
      <SubscribeContent {...props} />
    </Suspense>
  );
}
