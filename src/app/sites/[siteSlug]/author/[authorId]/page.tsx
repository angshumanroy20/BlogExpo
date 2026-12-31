import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PublicPostList } from "@/components/public/public-post-list";
import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedAuthorArchive,
  getCachedPublicSite,
} from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

const authorIdSchema = z.uuid();

interface AuthorPageProps {
  params: Promise<{ siteSlug: string; authorId: string }>;
}

export async function generateMetadata({
  params,
}: AuthorPageProps): Promise<Metadata> {
  const { siteSlug, authorId } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  const parsedAuthor = authorIdSchema.safeParse(authorId);
  if (!parsedSlug.success || !parsedAuthor.success) {
    return {};
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return {};
  }
  const archive = await getCachedAuthorArchive(site.id, parsedAuthor.data);
  if (!archive) {
    return { title: `Author not found — ${site.name}` };
  }
  const origin = getPublicSiteOrigin(site.slug);
  const canonical = `${origin}/author/${archive.authorId}`;
  const description = `Articles written by ${archive.name} on ${site.name}.`;

  return {
    title: `${archive.name} — ${site.name}`,
    description,
    alternates: { canonical },
    openGraph: {
      type: "profile",
      siteName: site.name,
      title: `${archive.name} — ${site.name}`,
      description,
      url: canonical,
      images: [{ url: `${origin}/og`, width: 1200, height: 630, alt: archive.name }],
    },
  };
}

async function AuthorContent({ params }: AuthorPageProps) {
  const { siteSlug, authorId } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  const parsedAuthor = authorIdSchema.safeParse(authorId);
  if (!parsedSlug.success || !parsedAuthor.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }
  const archive = await getCachedAuthorArchive(site.id, parsedAuthor.data);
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
          Author
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {archive.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          {archive.posts.length} published{" "}
          {archive.posts.length === 1 ? "post" : "posts"}
        </p>
      </header>
      <PublicPostList posts={archive.posts} prioritizeFirstImage />
    </div>
  );
}

export default function AuthorArchivePage(props: AuthorPageProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Loading author...</p>
      }
    >
      <AuthorContent {...props} />
    </Suspense>
  );
}
