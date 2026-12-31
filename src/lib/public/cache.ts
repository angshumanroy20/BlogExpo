/**
 * Tenant-scoped cache tag builders so cached public pages never bleed across
 * sites and mutations can revalidate precisely what changed.
 */
export const siteCacheTags = {
  site: (siteId: string): string => `site:${siteId}`,
  siteSlug: (slug: string): string => `site-slug:${slug.trim().toLowerCase()}`,
  posts: (siteId: string): string => `site:${siteId}:posts`,
  post: (siteId: string, slug: string): string =>
    `site:${siteId}:post:${slug.trim().toLowerCase()}`,
  pages: (siteId: string): string => `site:${siteId}:pages`,
  page: (siteId: string, slug: string): string =>
    `site:${siteId}:page:${slug.trim().toLowerCase()}`,
  taxonomies: (siteId: string): string => `site:${siteId}:taxonomies`,
  redirects: (siteId: string): string => `site:${siteId}:redirects`,
} as const;
