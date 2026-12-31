import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublicPostList } from "@/components/public/public-post-list";
import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedPublicSite,
  getCachedTagArchive,
} from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

interface TagPageProps {
  params: Promise<{ siteSlug: string; tagSlug: string }>;
}

export async function generateMetadata({
  params,
}: TagPageProps): Promise<Metadata> {
  const { siteSlug, tagSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return {};
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return {};
  }
  const archive = await getCachedTagArchive(site.id, tagSlug);
  if (!archive) {
    return { title: `Tag not found — ${site.name}` };
  }
  const origin = getPublicSiteOrigin(site.slug);
  const canonical = `${origin}/tag/${archive.slug}`;
  const description = `Published posts tagged #${archive.name} on ${site.name}.`;

  return {
    title: `#${archive.name} — ${site.name}`,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: site.name,
      title: `#${archive.name} — ${site.name}`,
      description,
      url: canonical,
      images: [{ url: `${origin}/og`, width: 1200, height: 630, alt: archive.name }],
    },
  };
}

async function TagContent({ params }: TagPageProps) {
  const { siteSlug, tagSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }
  const archive = await getCachedTagArchive(site.id, tagSlug);
  if (!archive) {
    notFound();
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2 border-b border-border pb-6">
        <Link
          href="/"
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          ← {site.name}
        </Link>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Tag
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          #{archive.name}
        </h1>
      </header>
      <PublicPostList posts={archive.posts} prioritizeFirstImage />
    </div>
  );
}

export default function TagArchivePage(props: TagPageProps) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading tag...</p>}
    >
      <TagContent {...props} />
    </Suspense>
  );
}
