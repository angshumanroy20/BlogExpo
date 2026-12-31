import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Suspense } from "react";
import { PostContentRenderer } from "@/components/posts/post-content-renderer";
import { CommentSection } from "@/components/public/comment-section";
import { PageViewBeacon } from "@/components/public/page-view-beacon";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { getServerSession } from "@/lib/auth";
import { hasActiveSiteMembership } from "@/lib/memberships/repository";
import { isSafeImageSrc, type TiptapDoc } from "@/lib/posts/content";
import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedApprovedComments,
  getCachedPublicPage,
  getCachedPublicPost,
  getCachedPublicSite,
  getCachedSiteRedirect,
} from "@/lib/public/queries";
import {
  buildArticleJsonLd,
  resolveCanonicalUrl,
  safeJsonLdStringify,
} from "@/lib/public/seo";
import { siteSlugSchema } from "@/lib/sites/validation";

interface PublicSlugPageProps {
  params: Promise<{ siteSlug: string; slug: string[] }>;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) {
    return "";
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function buildPaywallPreviewDoc(doc: TiptapDoc): TiptapDoc {
  const firstBlock = doc.content?.find((node) => node.type === "paragraph");
  return {
    type: "doc",
    content: firstBlock ? [firstBlock] : [],
  };
}

function normalizePath(segments: string[]): string {
  return `/${segments.map((part) => part.trim().toLowerCase()).join("/")}`;
}

export async function generateMetadata({
  params,
}: PublicSlugPageProps): Promise<Metadata> {
  const { siteSlug, slug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success || slug.length !== 1) {
    return {};
  }
  const singleSlug = slug[0];
  if (!singleSlug) {
    return {};
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return { title: "Not found" };
  }

  const origin = getPublicSiteOrigin(site.slug);
  const post = await getCachedPublicPost(site.id, singleSlug);
  if (post) {
    const title = post.seoTitle ?? `${post.title} — ${site.name}`;
    const description =
      post.seoDescription ?? post.excerpt ?? `${post.title} on ${site.name}.`;
    const canonical = resolveCanonicalUrl(
      post.canonicalUrl,
      `${origin}/${post.slug}`,
    );
    const ogImageUrl =
      post.coverImageUrl && /^https?:\/\//i.test(post.coverImageUrl)
        ? post.coverImageUrl
        : `${origin}/og/${encodeURIComponent(post.slug)}`;

    return {
      title,
      description,
      alternates: { canonical },
      robots: post.noIndex ? { index: false, follow: false } : undefined,
      openGraph: {
        type: "article",
        siteName: site.name,
        title,
        description,
        url: canonical,
        publishedTime: post.publishedAt,
        modifiedTime: post.updatedAt,
        authors: [post.authorName],
        tags: post.tags.map((tag) => tag.name),
        images: [
          {
            url: ogImageUrl,
            width: 1200,
            height: 630,
            alt: post.coverImageAlt ?? post.title,
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [ogImageUrl],
      },
    };
  }

  const page = await getCachedPublicPage(site.id, singleSlug);
  if (page) {
    const title = page.seoTitle ?? `${page.title} — ${site.name}`;
    const description = page.seoDescription ?? `${page.title} on ${site.name}.`;
    const canonical = resolveCanonicalUrl(
      page.canonicalUrl,
      `${origin}/${page.slug}`,
    );
    return {
      title,
      description,
      alternates: { canonical },
      robots: page.noIndex ? { index: false, follow: false } : undefined,
      openGraph: {
        type: "website",
        siteName: site.name,
        title,
        description,
        url: canonical,
        images: [{ url: `${origin}/og`, width: 1200, height: 630, alt: title }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [`${origin}/og`],
      },
    };
  }

  const redirectTarget = await getCachedSiteRedirect(
    site.id,
    normalizePath(slug),
  );
  if (redirectTarget) {
    return {};
  }

  notFound();
}

async function PublicSlugContent({ params }: PublicSlugPageProps) {
  const { siteSlug, slug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success || slug.length === 0) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }

  const origin = getPublicSiteOrigin(site.slug);
  if (slug.length === 1 && slug[0]) {
    const singleSlug = slug[0];
    const post = await getCachedPublicPost(site.id, singleSlug);
    if (post) {
      let paywalled = false;
      if (post.isPaid) {
        const session = await getServerSession();
        const entitled = await hasActiveSiteMembership(
          getDb(),
          site.id,
          session?.user.id,
        );
        paywalled = !entitled;
      }
      const approvedComments = await getCachedApprovedComments(
        site.id,
        post.id,
        post.slug,
      );
      const renderedDoc = paywalled
        ? buildPaywallPreviewDoc(post.contentJson)
        : post.contentJson;
      const appSignInUrl = `${getEnv().APP_URL.replace(/\/+$/, "")}/sign-in`;
      const dateLabel = formatDate(post.publishedAt);
      const safeCover =
        post.coverImageUrl && isSafeImageSrc(post.coverImageUrl)
          ? post.coverImageUrl
          : null;
      const canonical = resolveCanonicalUrl(
        post.canonicalUrl,
        `${origin}/${post.slug}`,
      );
      const jsonLd = buildArticleJsonLd({
        title: post.title,
        description:
          post.seoDescription ?? post.excerpt ?? `${post.title} on ${site.name}.`,
        url: canonical,
        imageUrl:
          post.coverImageUrl && /^https?:\/\//i.test(post.coverImageUrl)
            ? post.coverImageUrl
            : `${origin}/og/${encodeURIComponent(post.slug)}`,
        authorName: post.authorName,
        publisherName: site.name,
        publishedAt: new Date(post.publishedAt),
        modifiedAt: new Date(post.updatedAt),
        tags: post.tags.map((tag) => tag.name),
      });

      return (
        <>
          <PageViewBeacon path={`/${post.slug}`} postSlug={post.slug} />
          <article className="mx-auto max-w-2xl space-y-8">
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
          />

          <header className="space-y-4 border-b border-border pb-6">
            {post.categories.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {post.categories.map((cat) => (
                  <Link
                    key={cat.slug}
                    href={`/category/${cat.slug}`}
                    className="text-xs font-medium tracking-wide text-muted-foreground uppercase underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            ) : null}

            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              {post.title}
            </h1>

            {post.excerpt ? (
              <p className="text-lg leading-7 text-muted-foreground">
                {post.excerpt}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {post.authorId ? (
                <Link
                  href={`/author/${post.authorId}`}
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {post.authorName}
                </Link>
              ) : (
                <span className="font-medium text-foreground">
                  {post.authorName}
                </span>
              )}
              {dateLabel ? (
                <time dateTime={post.publishedAt}>{dateLabel}</time>
              ) : null}
              <span>{post.readingTimeMinutes} min read</span>
            </div>
          </header>

          {safeCover ? (
            <figure className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={safeCover}
                alt={post.coverImageAlt ?? post.title}
                width={1200}
                height={675}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                sizes="(max-width: 768px) 100vw, 672px"
                className="aspect-[16/9] h-auto w-full rounded-xl border border-border bg-muted object-cover"
              />
              {post.coverImageAlt ? (
                <figcaption className="text-center text-xs text-muted-foreground">
                  {post.coverImageAlt}
                </figcaption>
              ) : null}
            </figure>
          ) : null}

          <PostContentRenderer doc={renderedDoc} />

          {paywalled ? (
            <aside
              aria-label="Members-only content"
              className="space-y-4 rounded-xl border border-border bg-card p-6 text-center"
            >
              <h2 className="text-xl font-semibold tracking-tight">
                This post is for paid members
              </h2>
              <p className="text-sm text-muted-foreground">
                Subscribe to {site.name} to read the full issue and unlock
                members-only archives.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/membership"
                  className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
                >
                  View membership
                </Link>
                <a
                  href={appSignInUrl}
                  className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
                >
                  Sign in
                </a>
              </div>
            </aside>
          ) : null}

          {post.tags.length > 0 ? (
            <footer className="flex flex-wrap items-center gap-2 border-t border-border pt-6">
              <span className="text-xs font-medium text-muted-foreground">
                Tags:
              </span>
              {post.tags.map((tag) => (
                <Link
                  key={tag.slug}
                  href={`/tag/${tag.slug}`}
                  className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  #{tag.name}
                </Link>
              ))}
            </footer>
          ) : null}
          </article>

          <div className="mt-12">
            <CommentSection
              postSlug={post.slug}
              initialComments={approvedComments}
            />
          </div>
        </>
      );
    }

    const staticPage = await getCachedPublicPage(site.id, singleSlug);
    if (staticPage) {
      return (
        <>
          <PageViewBeacon path={`/${staticPage.slug}`} />
          <article className="mx-auto max-w-2xl space-y-6">
            <header className="border-b border-border pb-4">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                {staticPage.title}
              </h1>
            </header>
            <PostContentRenderer doc={staticPage.contentJson} />
          </article>
        </>
      );
    }
  }

  // Check single- and multi-segment redirects scoped to this site_id.
  const redirectTarget = await getCachedSiteRedirect(
    site.id,
    normalizePath(slug),
  );
  if (redirectTarget) {
    if (redirectTarget.statusCode === 301 || redirectTarget.statusCode === 308) {
      permanentRedirect(redirectTarget.toPath);
    }
    redirect(redirectTarget.toPath);
  }

  notFound();
}

export default function PublicSlugPage(props: PublicSlugPageProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Loading article...</p>
      }
    >
      <PublicSlugContent {...props} />
    </Suspense>
  );
}
