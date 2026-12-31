import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ThemeCustomizer } from "@/components/dashboard/theme-customizer";
import { getDb } from "@/db";
import { getEnv, isS3Configured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { AuthorizationError, hasSitePermission } from "@/lib/authz";
import { getCachedPublicHomeData } from "@/lib/public/queries";
import { getSiteDetailsForMember } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";
import { getSiteThemeConfig } from "@/lib/themes/repository";

export const metadata: Metadata = {
  title: "Theme customizer — BlogExpo",
};

interface ThemePageProps {
  params: Promise<{ siteId: string }>;
}

const FALLBACK_PREVIEW_POSTS = [
  {
    id: "preview-1",
    title: "Why lean publishing platforms feel noticeably faster",
    slug: "lean-publishing",
    excerpt:
      "Removing plugin bloat and shipping pure server-rendered HTML keeps Core Web Vitals green.",
    coverImageUrl: null,
    coverImageAlt: null,
    readingTimeMinutes: 3,
    authorId: null,
    authorName: "Editorial Team",
    publishedAt: "2026-12-20T12:00:00.000Z",
    categories: [{ name: "Engineering", slug: "engineering" }],
    tags: [{ name: "speed", slug: "speed" }],
  },
  {
    id: "preview-2",
    title: "Notes on typography and calm reading spaces",
    slug: "calm-reading",
    excerpt:
      "System font pairings and clear line lengths eliminate font-swap layout shifts on mobile.",
    coverImageUrl: null,
    coverImageAlt: null,
    readingTimeMinutes: 2,
    authorId: null,
    authorName: "Design Desk",
    publishedAt: "2026-12-18T12:00:00.000Z",
    categories: [{ name: "Design", slug: "design" }],
    tags: [{ name: "typography", slug: "typography" }],
  },
];

async function ThemePageContent({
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
  let themeData;
  try {
    site = await getSiteDetailsForMember(db, parsedId.data, session.user.id);
    themeData = await getSiteThemeConfig(db, site.id, session.user.id);
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 403) {
      notFound();
    }
    throw error;
  }

  const homeData = await getCachedPublicHomeData(site.id, 1);
  const canEdit = hasSitePermission(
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
        <h1 className="text-2xl font-semibold tracking-tight">
          Theme &amp; layout
        </h1>
        <p className="text-sm text-muted-foreground">
          Choose between three data-driven themes and customize your logo, colors, fonts, navigation, and homepage layout live.
        </p>
      </header>

      <ThemeCustomizer
        siteId={site.id}
        siteName={themeData.siteName}
        siteSlug={themeData.siteSlug}
        siteTagline={themeData.siteTagline}
        initialConfig={themeData.themeConfig}
        canEdit={canEdit}
        s3Configured={isS3Configured(getEnv())}
        samplePosts={
          homeData.posts.length > 0 ? homeData.posts : FALLBACK_PREVIEW_POSTS
        }
        sampleCategories={homeData.categories}
        sampleTags={homeData.tags}
      />
    </div>
  );
}

export default function ThemePage({ params }: ThemePageProps) {
  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading theme customizer...</p>
        }
      >
        <ThemePageContent params={params} />
      </Suspense>
    </main>
  );
}
