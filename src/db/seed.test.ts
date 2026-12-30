import { describe, expect, it } from "vitest";
import { tiptapDocSchema } from "@/lib/posts/content";
import { buildSeedData } from "./seed-data";

describe("buildSeedData integrity", () => {
  const data = buildSeedData();

  it("produces valid allowlisted Tiptap JSON across posts, pages, and revisions", () => {
    for (const post of data.posts) {
      expect(tiptapDocSchema.safeParse(post.contentJson).success).toBe(true);
    }
    for (const page of data.pages) {
      expect(tiptapDocSchema.safeParse(page.contentJson).success).toBe(true);
    }
    for (const rev of data.revisions) {
      expect(tiptapDocSchema.safeParse(rev.contentJson).success).toBe(true);
    }
  });

  it("satisfies post status timestamp and soft-delete slug invariants", () => {
    const activeSlugs = new Set<string>();
    for (const post of data.posts) {
      if (post.status === "scheduled") {
        expect(post.scheduledAt).not.toBeNull();
      }
      if (post.status === "published") {
        expect(post.publishedAt).not.toBeNull();
      }
      if (post.deletedAt === null) {
        const key = `${post.siteId}:${post.slug}`;
        expect(activeSlugs.has(key)).toBe(false);
        activeSlugs.add(key);
      }
    }
  });

  it("keeps all cross-table references within the same site_id", () => {
    const postSite = new Map(data.posts.map((p) => [p.id, p.siteId]));
    const pageSite = new Map(data.pages.map((p) => [p.id, p.siteId]));
    const mediaSite = new Map(data.media.map((m) => [m.id, m.siteId]));
    const categorySite = new Map(data.categories.map((c) => [c.id, c.siteId]));
    const tagSite = new Map(data.tags.map((t) => [t.id, t.siteId]));

    for (const post of data.posts) {
      if (post.coverMediaId) {
        expect(mediaSite.get(post.coverMediaId)).toBe(post.siteId);
      }
      if (post.ogImageMediaId) {
        expect(mediaSite.get(post.ogImageMediaId)).toBe(post.siteId);
      }
    }
    for (const rev of data.revisions) {
      const hasPost = rev.postId !== null;
      const hasPage = rev.pageId !== null;
      expect(hasPost !== hasPage).toBe(true);
      if (rev.postId) {
        expect(postSite.get(rev.postId)).toBe(rev.siteId);
      }
      if (rev.pageId) {
        expect(pageSite.get(rev.pageId)).toBe(rev.siteId);
      }
    }
    for (const link of data.postCategories) {
      expect(postSite.get(link.postId)).toBe(link.siteId);
      expect(categorySite.get(link.categoryId)).toBe(link.siteId);
    }
    for (const link of data.postTags) {
      expect(postSite.get(link.postId)).toBe(link.siteId);
      expect(tagSite.get(link.tagId)).toBe(link.siteId);
    }
    for (const comment of data.comments) {
      expect(postSite.get(comment.postId)).toBe(comment.siteId);
    }
  });
});
