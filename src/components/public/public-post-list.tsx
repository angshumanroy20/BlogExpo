import Link from "next/link";
import { isSafeImageSrc } from "@/lib/posts/content";
import type { PublicPostCard } from "@/lib/public/queries";

function formatPublishDate(iso: string): string {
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

/**
 * Zero-client-JS responsive post listing for public reader pages.
 * External writer cover images use explicit aspect ratios & width/height to prevent CLS.
 */
export function PublicPostList({
  posts,
  prioritizeFirstImage = false,
}: {
  posts: PublicPostCard[];
  prioritizeFirstImage?: boolean;
}) {
  if (posts.length === 0) {
    return (
      <p className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
        No published posts yet.
      </p>
    );
  }

  return (
    <div className="divide-y divide-border">
      {posts.map((post, index) => {
        const isFirst = prioritizeFirstImage && index === 0;
        const safeCover =
          post.coverImageUrl && isSafeImageSrc(post.coverImageUrl)
            ? post.coverImageUrl
            : null;
        const dateLabel = formatPublishDate(post.publishedAt);

        return (
          <article
            key={post.id}
            className="grid gap-5 py-8 first:pt-2 sm:grid-cols-[1fr_auto]"
          >
            <div className="min-w-0 space-y-2.5">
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

              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                <Link
                  href={`/${post.slug}`}
                  className="underline-offset-4 hover:underline"
                >
                  {post.title}
                </Link>
              </h2>

              {post.excerpt ? (
                <p className="text-sm leading-6 text-muted-foreground sm:text-base">
                  {post.excerpt}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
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
                {dateLabel ? <time dateTime={post.publishedAt}>{dateLabel}</time> : null}
                <span>{post.readingTimeMinutes} min read</span>
              </div>

              {post.tags.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5 pt-1">
                  {post.tags.map((tag) => (
                    <li key={tag.slug}>
                      <Link
                        href={`/tag/${tag.slug}`}
                        className="inline-block rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        #{tag.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {safeCover ? (
              <Link
                href={`/${post.slug}`}
                className="block w-full overflow-hidden rounded-lg border border-border bg-muted sm:w-52"
                aria-label={post.title}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={safeCover}
                  alt={post.coverImageAlt ?? post.title}
                  width={640}
                  height={360}
                  loading={isFirst ? "eager" : "lazy"}
                  decoding="async"
                  fetchPriority={isFirst ? "high" : "auto"}
                  sizes="(max-width: 640px) 100vw, 208px"
                  className="aspect-[16/9] h-full w-full object-cover"
                />
              </Link>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
