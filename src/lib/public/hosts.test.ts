import { describe, expect, it } from "vitest";
import {
  buildPublicSiteOrigin,
  extractSiteSlugFromHost,
  isPlatformPath,
  sanitizeRelativeRedirectPath,
} from "./hosts";

describe("extractSiteSlugFromHost", () => {
  it("extracts valid tenant subdomains on localhost and production domains", () => {
    expect(
      extractSiteSlugFromHost("acme-notes.localhost:3000", "localhost:3000"),
    ).toBe("acme-notes");
    expect(
      extractSiteSlugFromHost("Field-Dispatch.BlogExpo.App", "blogexpo.app"),
    ).toBe("field-dispatch");
  });

  it("returns null for root domain, www, IPs, reserved slugs, nested subdomains, and foreign hosts", () => {
    expect(extractSiteSlugFromHost("localhost:3000", "localhost:3000")).toBeNull();
    expect(extractSiteSlugFromHost("www.blogexpo.app", "blogexpo.app")).toBeNull();
    expect(extractSiteSlugFromHost("127.0.0.1:3000", "localhost:3000")).toBeNull();
    expect(extractSiteSlugFromHost("admin.blogexpo.app", "blogexpo.app")).toBeNull();
    expect(extractSiteSlugFromHost("api.localhost:3000", "localhost:3000")).toBeNull();
    expect(extractSiteSlugFromHost("a.b.blogexpo.app", "blogexpo.app")).toBeNull();
    expect(extractSiteSlugFromHost("evil.com", "blogexpo.app")).toBeNull();
    expect(extractSiteSlugFromHost("ab.blogexpo.app", "blogexpo.app")).toBeNull();
    expect(extractSiteSlugFromHost(null, "blogexpo.app")).toBeNull();
  });
});

describe("buildPublicSiteOrigin", () => {
  it("uses http for localhost dev and https for production", () => {
    expect(
      buildPublicSiteOrigin("acme-notes", "localhost:3000", "http://127.0.0.1:3000"),
    ).toBe("http://acme-notes.localhost:3000");
    expect(
      buildPublicSiteOrigin("acme-notes", "blogexpo.app", "https://blogexpo.app"),
    ).toBe("https://acme-notes.blogexpo.app");
  });
});

describe("sanitizeRelativeRedirectPath", () => {
  it("allows single-slash paths and rejects open redirects", () => {
    expect(sanitizeRelativeRedirectPath("/new-slug")).toBe("/new-slug");
    expect(sanitizeRelativeRedirectPath("/posts/hello-world")).toBe(
      "/posts/hello-world",
    );
    expect(sanitizeRelativeRedirectPath("//evil.com")).toBeNull();
    expect(sanitizeRelativeRedirectPath("https://evil.com")).toBeNull();
    expect(sanitizeRelativeRedirectPath("/\\evil.com")).toBeNull();
    expect(sanitizeRelativeRedirectPath("javascript:alert(1)")).toBeNull();
  });
});

describe("isPlatformPath", () => {
  it("protects API, auth, dashboard, and asset paths", () => {
    expect(isPlatformPath("/api/health")).toBe(true);
    expect(isPlatformPath("/dashboard/sites/1")).toBe(true);
    expect(isPlatformPath("/sign-in")).toBe(true);
    expect(isPlatformPath("/_next/static/chunk.js")).toBe(true);
    expect(isPlatformPath("/faster-blog-without-plugins")).toBe(false);
    expect(isPlatformPath("/")).toBe(false);
  });
});
