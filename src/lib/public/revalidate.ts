import "server-only";
import { revalidateTag } from "next/cache";
import { siteCacheTags } from "./cache";

/**
 * Expires tenant-scoped public caches immediately from Route Handlers so
 * publish, unpublish, slug change, settings, and delete updates reflect on the
 * very next request without stale windows.
 */
export function revalidateSitePublicCache(
  siteId: string,
  options?: {
    siteSlug?: string;
    postSlugs?: string[];
    includeRedirects?: boolean;
    includeTaxonomies?: boolean;
    includePages?: boolean;
  },
): void {
  const tagsToExpire = new Set<string>([
    siteCacheTags.site(siteId),
    siteCacheTags.posts(siteId),
  ]);

  if (options?.siteSlug) {
    tagsToExpire.add(siteCacheTags.siteSlug(options.siteSlug));
  }
  if (options?.postSlugs) {
    for (const slug of options.postSlugs) {
      if (slug) {
        tagsToExpire.add(siteCacheTags.post(siteId, slug));
      }
    }
  }
  if (options?.includeRedirects) {
    tagsToExpire.add(siteCacheTags.redirects(siteId));
  }
  if (options?.includeTaxonomies) {
    tagsToExpire.add(siteCacheTags.taxonomies(siteId));
  }
  if (options?.includePages) {
    tagsToExpire.add(siteCacheTags.pages(siteId));
  }

  for (const tag of tagsToExpire) {
    revalidateTag(tag, { expire: 0 });
  }
}
