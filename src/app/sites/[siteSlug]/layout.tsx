import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ThemeToggle } from "@/components/public/theme-toggle";
import { isSafeImageSrc } from "@/lib/posts/content";
import { getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";
import {
  getBackgroundTintClass,
  getFontPairingStacks,
} from "@/lib/themes/contract";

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

  const { themeConfig } = site;
  const fonts = getFontPairingStacks(themeConfig.fontPairing);
  const tintClass = getBackgroundTintClass(themeConfig.backgroundTint);
  const safeLogo =
    themeConfig.logoUrl && isSafeImageSrc(themeConfig.logoUrl)
      ? themeConfig.logoUrl
      : null;

  return (
    <div
      className={`flex min-h-screen flex-col ${tintClass}`}
      style={{ fontFamily: fonts.body }}
    >
      <div
        aria-hidden="true"
        className="h-1 w-full"
        style={{ backgroundColor: themeConfig.accentColor }}
      />
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-6">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-3 underline-offset-4 hover:underline"
          >
            {safeLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={safeLogo}
                alt={themeConfig.logoAlt || site.name}
                width={36}
                height={36}
                decoding="async"
                className="h-9 w-9 shrink-0 rounded-md border border-border object-cover"
              />
            ) : null}
            <span className="min-w-0">
              <span
                className="block text-lg font-semibold tracking-tight"
                style={{ fontFamily: fonts.heading }}
              >
                {site.name}
              </span>
              {themeConfig.showTagline && site.tagline ? (
                <span className="block text-xs opacity-70 sm:text-sm">
                  {site.tagline}
                </span>
              ) : null}
            </span>
          </Link>

          <nav
            aria-label="Site navigation"
            className="flex flex-wrap items-center gap-4 text-sm"
          >
            <Link href="/" className="opacity-75 transition-opacity hover:opacity-100">
              Home
            </Link>
            {site.navPages.map((page) => (
              <Link
                key={page.slug}
                href={`/${page.slug}`}
                className="opacity-75 transition-opacity hover:opacity-100"
              >
                {page.title}
              </Link>
            ))}
            {themeConfig.navLinks.map((link, index) => {
              const isExternal = /^https?:\/\//i.test(link.href);
              if (isExternal) {
                return (
                  <a
                    key={`${link.href}-${index}`}
                    href={link.href}
                    rel="noopener noreferrer"
                    className="opacity-75 transition-opacity hover:opacity-100"
                  >
                    {link.label}
                  </a>
                );
              }
              return (
                <Link
                  key={`${link.href}-${index}`}
                  href={link.href}
                  className="opacity-75 transition-opacity hover:opacity-100"
                >
                  {link.label}
                </Link>
              );
            })}
            <Link
              href="/subscribe"
              className="opacity-75 transition-opacity hover:opacity-100"
            >
              Subscribe
            </Link>
            <Link
              href="/membership"
              className="opacity-75 transition-opacity hover:opacity-100"
            >
              Membership
            </Link>
            <Link
              href="/search"
              className="opacity-75 transition-opacity hover:opacity-100"
            >
              Search
            </Link>
            <a
              href="/rss.xml"
              className="opacity-75 transition-opacity hover:opacity-100"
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
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs opacity-70 sm:px-6">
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
