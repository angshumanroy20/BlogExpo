import Link from "next/link";
import { isSafeImageSrc } from "@/lib/posts/content";
import type {
  PublicPostCard,
  PublicSiteInfo,
  PublicTaxonomyItem,
} from "@/lib/public/queries";
import {
  getFontPairingStacks,
  type SiteThemeConfig,
} from "@/lib/themes/contract";

/**
 * Shared read-only data contract consumed by all built-in themes.
 * Themes are strictly static React Server Components driven by Zod-validated
 * config — they can never execute arbitrary user/server code.
 */
export interface ThemeHomeViewProps {
  site: Pick<PublicSiteInfo, "name" | "slug" | "tagline">;
  posts: PublicPostCard[];
  categories: PublicTaxonomyItem[];
  tags: PublicTaxonomyItem[];
  page: number;
  totalPages: number;
  config: SiteThemeConfig;
  previewMode?: boolean;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) {
    return "";
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function ThemeLink({
  href,
  previewMode,
  className,
  children,
}: {
  href: string;
  previewMode?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  if (previewMode) {
    return <span className={className}>{children}</span>;
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

function PaginationBar({
  page,
  totalPages,
  previewMode,
}: {
  page: number;
  totalPages: number;
  previewMode?: boolean;
}) {
  if (totalPages <= 1 || previewMode) {
    return null;
  }
  return (
    <nav
      aria-label="Pagination"
      className="mt-8 flex items-center justify-between border-t border-border pt-6 text-sm"
    >
      {page > 1 ? (
        <Link
          href={page === 2 ? "/" : `/?page=${page - 1}`}
          className="rounded-md border border-border px-3 py-1.5 hover:bg-muted"
        >
          ← Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="text-xs text-muted-foreground">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link
          href={`/?page=${page + 1}`}
          className="rounded-md border border-border px-3 py-1.5 hover:bg-muted"
        >
          Older →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function TopicsFooter({
  categories,
  tags,
  previewMode,
}: {
  categories: PublicTaxonomyItem[];
  tags: PublicTaxonomyItem[];
  previewMode?: boolean;
}) {
  if (categories.length === 0 && tags.length === 0) {
    return null;
  }
  return (
    <aside
      aria-label="Browse topics"
      className="grid gap-6 border-t border-border pt-8 sm:grid-cols-2"
    >
      {categories.length > 0 ? (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold tracking-wider uppercase opacity-75">
            Categories
          </h2>
          <ul className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <li key={cat.id}>
                <ThemeLink
                  previewMode={previewMode}
                  href={`/category/${cat.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
                >
                  <span>{cat.name}</span>
                  <span className="opacity-65">{cat.postCount}</span>
                </ThemeLink>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tags.length > 0 ? (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold tracking-wider uppercase opacity-75">
            Tags
          </h2>
          <ul className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <li key={tag.id}>
                <ThemeLink
                  previewMode={previewMode}
                  href={`/tag/${tag.slug}`}
                  className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs opacity-80 hover:bg-muted hover:opacity-100"
                >
                  <span>#{tag.name}</span>
                  <span>{tag.postCount}</span>
                </ThemeLink>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}

function CoverImage({
  post,
  prioritize,
  aspectClass = "aspect-[16/9]",
}: {
  post: PublicPostCard;
  prioritize: boolean;
  aspectClass?: string;
}) {
  const safeCover =
    post.coverImageUrl && isSafeImageSrc(post.coverImageUrl)
      ? post.coverImageUrl
      : null;
  if (!safeCover) {
    return null;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={safeCover}
      alt={post.coverImageAlt ?? post.title}
      width={800}
      height={450}
      loading={prioritize ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={prioritize ? "high" : "auto"}
      className={`${aspectClass} w-full rounded-lg border border-border bg-muted object-cover`}
    />
  );
}

function PostCards({
  posts,
  config,
  previewMode,
  headingFont,
}: {
  posts: PublicPostCard[];
  config: SiteThemeConfig;
  previewMode?: boolean;
  headingFont: string;
}) {
  if (posts.length === 0) {
    return (
      <p className="rounded-lg border border-border p-8 text-center text-sm opacity-70">
        No published posts yet.
      </p>
    );
  }

  const renderPostMeta = (post: PublicPostCard) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-70">
      {post.authorId ? (
        <ThemeLink
          previewMode={previewMode}
          href={`/author/${post.authorId}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {post.authorName}
        </ThemeLink>
      ) : (
        <span className="font-medium">{post.authorName}</span>
      )}
      {formatDate(post.publishedAt) ? (
        <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
      ) : null}
      {config.showReadingTime ? (
        <span>{post.readingTimeMinutes} min read</span>
      ) : null}
    </div>
  );

  // Layout 1: Grid (2 columns)
  if (config.homepageLayout === "grid") {
    return (
      <div className="grid gap-6 sm:grid-cols-2">
        {posts.map((post, idx) => (
          <article
            key={post.id}
            className="flex flex-col overflow-hidden rounded-xl border border-border bg-card/60"
          >
            {config.showCoverImages && post.coverImageUrl ? (
              <ThemeLink previewMode={previewMode} href={`/${post.slug}`}>
                <CoverImage
                  post={post}
                  prioritize={idx === 0}
                  aspectClass="aspect-[16/9]"
                />
              </ThemeLink>
            ) : null}
            <div className="flex flex-1 flex-col gap-2.5 p-5">
              {post.categories[0] ? (
                <span
                  className="text-[11px] font-semibold tracking-wider uppercase"
                  style={{ color: config.accentColor }}
                >
                  {post.categories[0].name}
                </span>
              ) : null}
              <h2
                className="text-xl font-semibold tracking-tight"
                style={{ fontFamily: headingFont }}
              >
                <ThemeLink
                  previewMode={previewMode}
                  href={`/${post.slug}`}
                  className="underline-offset-4 hover:underline"
                >
                  {post.title}
                </ThemeLink>
              </h2>
              {post.excerpt ? (
                <p className="text-sm leading-6 opacity-75">{post.excerpt}</p>
              ) : null}
              <div className="mt-auto pt-2">{renderPostMeta(post)}</div>
            </div>
          </article>
        ))}
      </div>
    );
  }

  // Layout 2: Featured lead post + list below
  if (config.homepageLayout === "featured-list") {
    const [lead, ...rest] = posts;
    return (
      <div className="space-y-8">
        {lead ? (
          <article className="space-y-4 rounded-xl border border-border bg-card/50 p-6">
            {config.showCoverImages && lead.coverImageUrl ? (
              <ThemeLink previewMode={previewMode} href={`/${lead.slug}`}>
                <CoverImage post={lead} prioritize />
              </ThemeLink>
            ) : null}
            {lead.categories[0] ? (
              <p
                className="text-xs font-semibold tracking-wider uppercase"
                style={{ color: config.accentColor }}
              >
                Featured · {lead.categories[0].name}
              </p>
            ) : null}
            <h2
              className="text-2xl font-semibold tracking-tight sm:text-3xl"
              style={{ fontFamily: headingFont }}
            >
              <ThemeLink
                previewMode={previewMode}
                href={`/${lead.slug}`}
                className="underline-offset-4 hover:underline"
              >
                {lead.title}
              </ThemeLink>
            </h2>
            {lead.excerpt ? (
              <p className="max-w-2xl text-base leading-7 opacity-80">
                {lead.excerpt}
              </p>
            ) : null}
            {renderPostMeta(lead)}
          </article>
        ) : null}

        {rest.length > 0 ? (
          <div className="divide-y divide-border">
            {rest.map((post) => (
              <article key={post.id} className="space-y-2 py-6">
                <h3
                  className="text-xl font-semibold tracking-tight"
                  style={{ fontFamily: headingFont }}
                >
                  <ThemeLink
                    previewMode={previewMode}
                    href={`/${post.slug}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {post.title}
                  </ThemeLink>
                </h3>
                {post.excerpt ? (
                  <p className="text-sm leading-6 opacity-75">{post.excerpt}</p>
                ) : null}
                {renderPostMeta(post)}
              </article>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  // Layout 3: Classic list
  return (
    <div className="divide-y divide-border">
      {posts.map((post, idx) => (
        <article
          key={post.id}
          className="grid gap-5 py-7 first:pt-2 sm:grid-cols-[1fr_auto]"
        >
          <div className="min-w-0 space-y-2">
            {post.categories.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {post.categories.map((cat) => (
                  <ThemeLink
                    key={cat.slug}
                    previewMode={previewMode}
                    href={`/category/${cat.slug}`}
                    className="text-xs font-medium tracking-wide uppercase underline-offset-4 opacity-70 hover:underline hover:opacity-100"
                  >
                    {cat.name}
                  </ThemeLink>
                ))}
              </div>
            ) : null}
            <h2
              className="text-xl font-semibold tracking-tight sm:text-2xl"
              style={{ fontFamily: headingFont }}
            >
              <ThemeLink
                previewMode={previewMode}
                href={`/${post.slug}`}
                className="underline-offset-4 hover:underline"
              >
                {post.title}
              </ThemeLink>
            </h2>
            {post.excerpt ? (
              <p className="text-sm leading-6 opacity-75">{post.excerpt}</p>
            ) : null}
            {renderPostMeta(post)}
          </div>

          {config.showCoverImages && post.coverImageUrl ? (
            <ThemeLink
              previewMode={previewMode}
              href={`/${post.slug}`}
              className="block w-full sm:w-48"
            >
              <CoverImage post={post} prioritize={idx === 0} />
            </ThemeLink>
          ) : null}
        </article>
      ))}
    </div>
  );
}

/**
 * Theme 1: Editorial — warm serif long-form publication.
 */
function EditorialHomeView(props: ThemeHomeViewProps) {
  const fonts = getFontPairingStacks(props.config.fontPairing);
  return (
    <div className="mx-auto max-w-2xl space-y-10" style={{ fontFamily: fonts.body }}>
      <section className="space-y-3 border-b-2 pb-6 text-center" style={{ borderColor: props.config.accentColor }}>
        <p className="text-[11px] font-semibold tracking-[0.2em] uppercase opacity-65">
          Essays &amp; Notes
        </p>
        <h1
          className="text-4xl font-semibold tracking-tight sm:text-5xl"
          style={{ fontFamily: fonts.heading }}
        >
          {props.site.name}
        </h1>
        {props.config.showTagline && props.site.tagline ? (
          <p className="mx-auto max-w-lg text-base italic opacity-75">
            {props.site.tagline}
          </p>
        ) : null}
      </section>

      <PostCards
        posts={props.posts}
        config={props.config}
        previewMode={props.previewMode}
        headingFont={fonts.heading}
      />
      <PaginationBar
        page={props.page}
        totalPages={props.totalPages}
        previewMode={props.previewMode}
      />
      <TopicsFooter
        categories={props.categories}
        tags={props.tags}
        previewMode={props.previewMode}
      />
    </div>
  );
}

/**
 * Theme 2: Minimal — crisp scannable chronological index.
 */
function MinimalHomeView(props: ThemeHomeViewProps) {
  const fonts = getFontPairingStacks(props.config.fontPairing);
  return (
    <div className="mx-auto max-w-3xl space-y-10" style={{ fontFamily: fonts.body }}>
      <section className="space-y-2 border-b border-border pb-6">
        <h1
          className="text-3xl font-semibold tracking-tight"
          style={{ fontFamily: fonts.heading }}
        >
          {props.site.name}
        </h1>
        {props.config.showTagline && props.site.tagline ? (
          <p className="max-w-xl text-sm opacity-70">{props.site.tagline}</p>
        ) : null}
      </section>

      {props.config.homepageLayout === "list" && props.posts.length > 0 ? (
        <ul className="divide-y divide-border">
          {props.posts.map((post) => (
            <li
              key={post.id}
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <ThemeLink
                previewMode={props.previewMode}
                href={`/${post.slug}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {post.title}
              </ThemeLink>
              <div className="flex shrink-0 items-center gap-3 text-xs opacity-65">
                <time dateTime={post.publishedAt}>
                  {formatDate(post.publishedAt)}
                </time>
                {props.config.showReadingTime ? (
                  <span>{post.readingTimeMinutes} min</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <PostCards
          posts={props.posts}
          config={props.config}
          previewMode={props.previewMode}
          headingFont={fonts.heading}
        />
      )}

      <PaginationBar
        page={props.page}
        totalPages={props.totalPages}
        previewMode={props.previewMode}
      />
      <TopicsFooter
        categories={props.categories}
        tags={props.tags}
        previewMode={props.previewMode}
      />
    </div>
  );
}

/**
 * Theme 3: Magazine — bold masthead and multi-column publication layout.
 */
function MagazineHomeView(props: ThemeHomeViewProps) {
  const fonts = getFontPairingStacks(props.config.fontPairing);
  return (
    <div className="space-y-10" style={{ fontFamily: fonts.body }}>
      <section
        className="space-y-3 rounded-2xl border border-border p-8"
        style={{
          borderTopWidth: "6px",
          borderTopColor: props.config.accentColor,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-xs font-bold tracking-[0.18em] uppercase"
            style={{ color: props.config.accentColor }}
          >
            Publication Dispatch
          </span>
          <span className="text-xs opacity-65">{props.posts.length} stories</span>
        </div>
        <h1
          className="text-4xl font-bold tracking-tight sm:text-5xl"
          style={{ fontFamily: fonts.heading }}
        >
          {props.site.name}
        </h1>
        {props.config.showTagline && props.site.tagline ? (
          <p className="max-w-2xl text-base opacity-80">{props.site.tagline}</p>
        ) : null}
      </section>

      <PostCards
        posts={props.posts}
        config={props.config}
        previewMode={props.previewMode}
        headingFont={fonts.heading}
      />
      <PaginationBar
        page={props.page}
        totalPages={props.totalPages}
        previewMode={props.previewMode}
      />
      <TopicsFooter
        categories={props.categories}
        tags={props.tags}
        previewMode={props.previewMode}
      />
    </div>
  );
}

export function renderThemeHome(props: ThemeHomeViewProps) {
  switch (props.config.themeId) {
    case "minimal":
      return <MinimalHomeView {...props} />;
    case "magazine":
      return <MagazineHomeView {...props} />;
    case "editorial":
    default:
      return <EditorialHomeView {...props} />;
  }
}
