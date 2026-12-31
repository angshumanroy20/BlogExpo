import "server-only";
import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db";
import {
  categories,
  pages,
  postCategories,
  posts,
  postTags,
  redirects,
  sites,
  tags,
  user,
} from "@/db/schema";
import type { TiptapDoc } from "@/lib/posts/content";
import {
  listApprovedCommentsForPost,
  type PublicCommentNode,
} from "@/lib/comments/repository";
import {
  resolveThemeConfig,
  type SiteThemeConfig,
} from "@/lib/themes/contract";
import { siteCacheTags } from "./cache";
import { sanitizeRelativeRedirectPath } from "./hosts";

const DELETED_AUTHOR_LABEL = "Deleted author";
const HOME_PAGE_SIZE = 10;

export interface PublicNavPage {
  title: string;
  slug: string;
}

export interface PublicSiteInfo {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  accentColor: string;
  themeConfig: SiteThemeConfig;
  navPages: PublicNavPage[];
}

export interface PublicTaxonomyItem {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  postCount: number;
}

export interface PublicPostCard {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  readingTimeMinutes: number;
  authorId: string | null;
  authorName: string;
  publishedAt: string;
  categories: Array<{ name: string; slug: string }>;
  tags: Array<{ name: string; slug: string }>;
}

export interface PublicPostFull extends PublicPostCard {
  contentJson: TiptapDoc;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  noIndex: boolean;
  isPaid: boolean;
  updatedAt: string;
}

export interface PublicPageFull {
  id: string;
  title: string;
  slug: string;
  contentJson: TiptapDoc;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  noIndex: boolean;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PublicHomeData {
  posts: PublicPostCard[];
  totalPosts: number;
  page: number;
  totalPages: number;
  categories: PublicTaxonomyItem[];
  tags: PublicTaxonomyItem[];
}

export interface PublicArchiveData {
  name: string;
  slug: string;
  description: string | null;
  posts: PublicPostCard[];
}

export interface PublicAuthorArchiveData {
  authorId: string;
  name: string;
  posts: PublicPostCard[];
}

export interface PublicRedirectTarget {
  toPath: string;
  statusCode: number;
}

export interface SitemapEntryData {
  path: string;
  lastModified: string;
  priority: number;
}

export interface PublicRssItemData {
  title: string;
  slug: string;
  excerpt: string | null;
  authorName: string;
  publishedAt: string;
  categories: string[];
}

async function attachTaxonomiesToPosts(
  siteId: string,
  rows: Array<{
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    coverImageUrl: string | null;
    coverImageAlt: string | null;
    readingTimeMinutes: number;
    authorId: string | null;
    authorName: string | null;
    publishedAt: Date | null;
  }>,
): Promise<PublicPostCard[]> {
  if (rows.length === 0) {
    return [];
  }
  const db = getDb();
  const postIds = rows.map((row) => row.id);

  const [catRows, tagRows] = await Promise.all([
    db
      .select({
        postId: postCategories.postId,
        name: categories.name,
        slug: categories.slug,
      })
      .from(postCategories)
      .innerJoin(
        categories,
        and(
          eq(postCategories.categoryId, categories.id),
          eq(postCategories.siteId, categories.siteId),
        ),
      )
      .where(
        and(
          eq(postCategories.siteId, siteId),
          sql`${postCategories.postId} IN (${sql.join(
            postIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        ),
      ),
    db
      .select({
        postId: postTags.postId,
        name: tags.name,
        slug: tags.slug,
      })
      .from(postTags)
      .innerJoin(
        tags,
        and(eq(postTags.tagId, tags.id), eq(postTags.siteId, tags.siteId)),
      )
      .where(
        and(
          eq(postTags.siteId, siteId),
          sql`${postTags.postId} IN (${sql.join(
            postIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        ),
      ),
  ]);

  const catMap = new Map<string, Array<{ name: string; slug: string }>>();
  for (const row of catRows) {
    const list = catMap.get(row.postId) ?? [];
    list.push({ name: row.name, slug: row.slug });
    catMap.set(row.postId, list);
  }

  const tagMap = new Map<string, Array<{ name: string; slug: string }>>();
  for (const row of tagRows) {
    const list = tagMap.get(row.postId) ?? [];
    list.push({ name: row.name, slug: row.slug });
    tagMap.set(row.postId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    coverImageUrl: row.coverImageUrl,
    coverImageAlt: row.coverImageAlt,
    readingTimeMinutes: row.readingTimeMinutes,
    authorId: row.authorId,
    authorName: row.authorName ?? DELETED_AUTHOR_LABEL,
    publishedAt: (row.publishedAt ?? new Date(0)).toISOString(),
    categories: catMap.get(row.id) ?? [],
    tags: tagMap.get(row.id) ?? [],
  }));
}

export async function getCachedPublicSite(
  siteSlug: string,
): Promise<PublicSiteInfo | null> {
  "use cache";
  const normalized = siteSlug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(siteCacheTags.siteSlug(normalized));

  const db = getDb();
  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      slug: sites.slug,
      tagline: sites.tagline,
      accentColor: sites.accentColor,
      themeConfig: sites.themeConfig,
    })
    .from(sites)
    .where(and(eq(sites.slug, normalized), isNull(sites.deletedAt)))
    .limit(1);

  const site = rows[0];
  if (!site) {
    return null;
  }

  cacheTag(siteCacheTags.site(site.id), siteCacheTags.pages(site.id));

  const navPages = await db
    .select({
      title: pages.title,
      slug: pages.slug,
    })
    .from(pages)
    .where(
      and(
        eq(pages.siteId, site.id),
        eq(pages.status, "published"),
        eq(pages.showInNav, true),
        isNull(pages.deletedAt),
      ),
    )
    .orderBy(asc(pages.navOrder), asc(pages.title))
    .limit(8);

  const themeConfig = resolveThemeConfig(site.themeConfig, site.accentColor);

  return {
    id: site.id,
    name: site.name,
    slug: site.slug,
    tagline: site.tagline,
    accentColor: themeConfig.accentColor,
    themeConfig,
    navPages,
  };
}

export async function getCachedPublicHomeData(
  siteId: string,
  pageNumber = 1,
): Promise<PublicHomeData> {
  "use cache";
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.taxonomies(siteId),
  );

  const page = Math.max(1, Math.trunc(pageNumber));
  const offset = (page - 1) * HOME_PAGE_SIZE;
  const db = getDb();

  const [postRows, totalRows, categoryRows, tagRows] = await Promise.all([
    db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        excerpt: posts.excerpt,
        coverImageUrl: posts.coverImageUrl,
        coverImageAlt: posts.coverImageAlt,
        readingTimeMinutes: posts.readingTimeMinutes,
        authorId: posts.authorId,
        authorName: user.name,
        publishedAt: posts.publishedAt,
      })
      .from(posts)
      .leftJoin(user, eq(posts.authorId, user.id))
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .orderBy(desc(posts.publishedAt))
      .limit(HOME_PAGE_SIZE)
      .offset(offset),
    db
      .select({ value: count() })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      ),
    db
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        description: categories.description,
        postCount: count(posts.id),
      })
      .from(categories)
      .innerJoin(
        postCategories,
        and(
          eq(postCategories.categoryId, categories.id),
          eq(postCategories.siteId, siteId),
        ),
      )
      .innerJoin(
        posts,
        and(
          eq(posts.id, postCategories.postId),
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .where(eq(categories.siteId, siteId))
      .groupBy(categories.id)
      .orderBy(asc(categories.name)),
    db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        postCount: count(posts.id),
      })
      .from(tags)
      .innerJoin(
        postTags,
        and(eq(postTags.tagId, tags.id), eq(postTags.siteId, siteId)),
      )
      .innerJoin(
        posts,
        and(
          eq(posts.id, postTags.postId),
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .where(eq(tags.siteId, siteId))
      .groupBy(tags.id)
      .orderBy(asc(tags.name)),
  ]);

  const totalPosts = totalRows[0]?.value ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalPosts / HOME_PAGE_SIZE));
  const cards = await attachTaxonomiesToPosts(siteId, postRows);

  return {
    posts: cards,
    totalPosts,
    page,
    totalPages,
    categories: categoryRows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      postCount: row.postCount,
    })),
    tags: tagRows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      postCount: row.postCount,
    })),
  };
}

export async function getCachedPublicPost(
  siteId: string,
  slug: string,
): Promise<PublicPostFull | null> {
  "use cache";
  const normalizedSlug = slug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.post(siteId, normalizedSlug),
  );

  const db = getDb();
  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      contentJson: posts.contentJson,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      seoTitle: posts.seoTitle,
      seoDescription: posts.seoDescription,
      canonicalUrl: posts.canonicalUrl,
      noIndex: posts.noIndex,
      isPaid: posts.isPaid,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorId: posts.authorId,
      authorName: user.name,
      publishedAt: posts.publishedAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.slug, normalizedSlug),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const [card] = await attachTaxonomiesToPosts(siteId, [row]);
  if (!card) {
    return null;
  }

  return {
    ...card,
    contentJson: row.contentJson,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    canonicalUrl: row.canonicalUrl,
    noIndex: row.noIndex,
    isPaid: row.isPaid,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getCachedPublicPage(
  siteId: string,
  slug: string,
): Promise<PublicPageFull | null> {
  "use cache";
  const normalizedSlug = slug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.pages(siteId),
    siteCacheTags.page(siteId, normalizedSlug),
  );

  const db = getDb();
  const rows = await db
    .select({
      id: pages.id,
      title: pages.title,
      slug: pages.slug,
      contentJson: pages.contentJson,
      seoTitle: pages.seoTitle,
      seoDescription: pages.seoDescription,
      canonicalUrl: pages.canonicalUrl,
      noIndex: pages.noIndex,
      publishedAt: pages.publishedAt,
      updatedAt: pages.updatedAt,
    })
    .from(pages)
    .where(
      and(
        eq(pages.siteId, siteId),
        eq(pages.slug, normalizedSlug),
        eq(pages.status, "published"),
        isNull(pages.deletedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    contentJson: row.contentJson,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    canonicalUrl: row.canonicalUrl,
    noIndex: row.noIndex,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getCachedCategoryArchive(
  siteId: string,
  categorySlug: string,
): Promise<PublicArchiveData | null> {
  "use cache";
  const normalizedSlug = categorySlug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.taxonomies(siteId),
  );

  const db = getDb();
  const catRows = await db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      description: categories.description,
    })
    .from(categories)
    .where(
      and(eq(categories.siteId, siteId), eq(categories.slug, normalizedSlug)),
    )
    .limit(1);

  const category = catRows[0];
  if (!category) {
    return null;
  }

  const postRows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorId: posts.authorId,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(postCategories)
    .innerJoin(
      posts,
      and(
        eq(postCategories.postId, posts.id),
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(postCategories.siteId, siteId),
        eq(postCategories.categoryId, category.id),
      ),
    )
    .orderBy(desc(posts.publishedAt))
    .limit(50);

  return {
    name: category.name,
    slug: category.slug,
    description: category.description,
    posts: await attachTaxonomiesToPosts(siteId, postRows),
  };
}

export async function getCachedTagArchive(
  siteId: string,
  tagSlug: string,
): Promise<PublicArchiveData | null> {
  "use cache";
  const normalizedSlug = tagSlug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.taxonomies(siteId),
  );

  const db = getDb();
  const tagRows = await db
    .select({
      id: tags.id,
      name: tags.name,
      slug: tags.slug,
    })
    .from(tags)
    .where(and(eq(tags.siteId, siteId), eq(tags.slug, normalizedSlug)))
    .limit(1);

  const tag = tagRows[0];
  if (!tag) {
    return null;
  }

  const postRows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorId: posts.authorId,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(postTags)
    .innerJoin(
      posts,
      and(
        eq(postTags.postId, posts.id),
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(and(eq(postTags.siteId, siteId), eq(postTags.tagId, tag.id)))
    .orderBy(desc(posts.publishedAt))
    .limit(50);

  return {
    name: tag.name,
    slug: tag.slug,
    description: null,
    posts: await attachTaxonomiesToPosts(siteId, postRows),
  };
}

export async function getCachedAuthorArchive(
  siteId: string,
  authorId: string,
): Promise<PublicAuthorArchiveData | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(siteCacheTags.site(siteId), siteCacheTags.posts(siteId));

  const db = getDb();
  const postRows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorId: posts.authorId,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .innerJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.authorId, authorId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .orderBy(desc(posts.publishedAt))
    .limit(50);

  const first = postRows[0];
  if (!first) {
    return null;
  }

  return {
    authorId,
    name: first.authorName,
    posts: await attachTaxonomiesToPosts(siteId, postRows),
  };
}

export async function getCachedSiteRedirect(
  siteId: string,
  fromPath: string,
): Promise<PublicRedirectTarget | null> {
  "use cache";
  const normalizedPath = fromPath.startsWith("/") ? fromPath : `/${fromPath}`;
  cacheLife("hours");
  cacheTag(siteCacheTags.site(siteId), siteCacheTags.redirects(siteId));

  const db = getDb();
  const rows = await db
    .select({
      toPath: redirects.toPath,
      statusCode: redirects.statusCode,
    })
    .from(redirects)
    .where(
      and(
        eq(redirects.siteId, siteId),
        eq(redirects.fromPath, normalizedPath),
        eq(redirects.isActive, true),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }
  const safeTarget = sanitizeRelativeRedirectPath(row.toPath);
  if (!safeTarget) {
    return null;
  }
  return {
    toPath: safeTarget,
    statusCode: row.statusCode,
  };
}

export async function getCachedSitemapEntries(
  siteId: string,
): Promise<SitemapEntryData[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.pages(siteId),
    siteCacheTags.taxonomies(siteId),
  );

  const db = getDb();
  const [postRows, pageRows, catRows, tagRows] = await Promise.all([
    db
      .select({
        slug: posts.slug,
        updatedAt: posts.updatedAt,
        publishedAt: posts.publishedAt,
        authorId: posts.authorId,
      })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          eq(posts.noIndex, false),
          isNull(posts.deletedAt),
        ),
      )
      .orderBy(desc(posts.publishedAt))
      .limit(1000),
    db
      .select({
        slug: pages.slug,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .where(
        and(
          eq(pages.siteId, siteId),
          eq(pages.status, "published"),
          eq(pages.noIndex, false),
          isNull(pages.deletedAt),
        ),
      )
      .limit(200),
    db
      .select({ slug: categories.slug, updatedAt: categories.updatedAt })
      .from(categories)
      .innerJoin(
        postCategories,
        and(
          eq(postCategories.categoryId, categories.id),
          eq(postCategories.siteId, siteId),
        ),
      )
      .innerJoin(
        posts,
        and(
          eq(posts.id, postCategories.postId),
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .where(eq(categories.siteId, siteId))
      .groupBy(categories.id),
    db
      .select({ slug: tags.slug })
      .from(tags)
      .innerJoin(
        postTags,
        and(eq(postTags.tagId, tags.id), eq(postTags.siteId, siteId)),
      )
      .innerJoin(
        posts,
        and(
          eq(posts.id, postTags.postId),
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .where(eq(tags.siteId, siteId))
      .groupBy(tags.id),
  ]);

  const nowIso = new Date().toISOString();
  const entries: SitemapEntryData[] = [
    { path: "/", lastModified: postRows[0]?.updatedAt.toISOString() ?? nowIso, priority: 1 },
  ];

  const authorIds = new Set<string>();
  for (const post of postRows) {
    entries.push({
      path: `/${post.slug}`,
      lastModified: post.updatedAt.toISOString(),
      priority: 0.8,
    });
    if (post.authorId) {
      authorIds.add(post.authorId);
    }
  }
  for (const page of pageRows) {
    entries.push({
      path: `/${page.slug}`,
      lastModified: page.updatedAt.toISOString(),
      priority: 0.7,
    });
  }
  for (const cat of catRows) {
    entries.push({
      path: `/category/${cat.slug}`,
      lastModified: cat.updatedAt.toISOString(),
      priority: 0.5,
    });
  }
  for (const tag of tagRows) {
    entries.push({
      path: `/tag/${tag.slug}`,
      lastModified: nowIso,
      priority: 0.4,
    });
  }
  for (const authorId of authorIds) {
    entries.push({
      path: `/author/${authorId}`,
      lastModified: nowIso,
      priority: 0.4,
    });
  }

  return entries;
}

export async function getCachedRssPosts(
  siteId: string,
): Promise<PublicRssItemData[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
    siteCacheTags.taxonomies(siteId),
  );

  const db = getDb();
  const postRows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      excerpt: posts.excerpt,
      coverImageUrl: posts.coverImageUrl,
      coverImageAlt: posts.coverImageAlt,
      readingTimeMinutes: posts.readingTimeMinutes,
      authorId: posts.authorId,
      authorName: user.name,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.authorId, user.id))
    .where(
      and(
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        isNull(posts.deletedAt),
      ),
    )
    .orderBy(desc(posts.publishedAt))
    .limit(20);

  const cards = await attachTaxonomiesToPosts(siteId, postRows);
  return cards.map((card) => ({
    title: card.title,
    slug: card.slug,
    excerpt: card.excerpt,
    authorName: card.authorName,
    publishedAt: card.publishedAt,
    categories: card.categories.map((cat) => cat.name),
  }));
}

export async function getCachedApprovedComments(
  siteId: string,
  postId: string,
  postSlug: string,
): Promise<PublicCommentNode[]> {
  "use cache";
  const normalizedSlug = postSlug.trim().toLowerCase();
  cacheLife("hours");
  cacheTag(
    siteCacheTags.site(siteId),
    siteCacheTags.post(siteId, normalizedSlug),
  );
  return listApprovedCommentsForPost(getDb(), siteId, postId);
}
