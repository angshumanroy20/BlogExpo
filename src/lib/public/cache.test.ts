import { describe, expect, it } from "vitest";
import { siteCacheTags } from "./cache";

describe("siteCacheTags", () => {
  it("scopes every tag by site identifier to prevent cross-tenant collisions", () => {
    expect(siteCacheTags.site("site-a")).not.toBe(siteCacheTags.site("site-b"));
    expect(siteCacheTags.posts("site-a")).toBe("site:site-a:posts");
    expect(siteCacheTags.post("site-a", "Hello")).toBe("site:site-a:post:hello");
    expect(siteCacheTags.page("site-b", "About")).toBe("site:site-b:page:about");
    expect(siteCacheTags.taxonomies("site-a")).toBe("site:site-a:taxonomies");
    expect(siteCacheTags.redirects("site-a")).toBe("site:site-a:redirects");
    expect(siteCacheTags.siteSlug("Acme-Notes")).toBe("site-slug:acme-notes");
  });
});
