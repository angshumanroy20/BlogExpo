import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ThemeToggle } from "@/components/public/theme-toggle";
import { getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

interface PublicLayoutProps {
  children: ReactNode;
  params: Promise<{ siteSlug: string }>;
}

async function PublicShell({
  params,
  children,
}: {
  params: Promise<{ siteSlug: string }>;
  children: ReactNode;
}) {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }

  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <div
        aria-hidden="true"
        className="h-1 w-full"
        style={{ backgroundColor: site.accentColor }}
      />
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-6">
          <div className="min-w-0">
            <Link
              href="/"
              className="text-lg font-semibold tracking-tight underline-offset-4 hover:underline"
            >
              {site.name}
            </Link>
            {site.tagline ? (
              <p className="text-xs text-muted-foreground sm:text-sm">
                {site.tagline}
              </p>
            ) : null}
          </div>

          <nav
            aria-label="Site navigation"
            className="flex flex-wrap items-center gap-4 text-sm"
          >
            <Link
              href="/"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              Home
            </Link>
            {site.navPages.map((page) => (
              <Link
                key={page.slug}
                href={`/${page.slug}`}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {page.title}
              </Link>
            ))}
            <a
              href="/rss.xml"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              RSS
            </a>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground sm:px-6">
          <p>© {new Date().getUTCFullYear()} {site.name}</p>
          <div className="flex items-center gap-4">
            <a href="/rss.xml" className="underline-offset-4 hover:underline">
              RSS Feed
            </a>
            <a
              href="/sitemap.xml"
              className="underline-offset-4 hover:underline"
            >
              Sitemap
            </a>
            <span>Powered by BlogExpo</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function PublicSiteLayout({
  children,
  params,
}: PublicLayoutProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-6 py-12 text-sm text-muted-foreground">
          Loading...
        </div>
      }
    >
      <PublicShell params={params}>{children}</PublicShell>
    </Suspense>
  );
}
