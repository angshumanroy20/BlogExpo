import { describe, expect, it } from "vitest";
import { checkSameOriginCsrf } from "./csrf";

describe("F1 (High): same-origin CSRF protection", () => {
  it("blocks cross-site Sec-Fetch-Site, null origin, and foreign Origin on mutations", () => {
    expect(
      checkSameOriginCsrf(
        new Request("https://blogexpo.vercel.app/api/sites", {
          method: "POST",
          headers: {
            host: "blogexpo.vercel.app",
            "sec-fetch-site": "cross-site",
          },
        }),
        { pathname: "/api/sites", appUrl: "https://blogexpo.vercel.app" },
      ),
    ).toEqual({ allowed: false, reason: "cross_site_fetch" });

    expect(
      checkSameOriginCsrf(
        new Request("https://blogexpo.vercel.app/api/sites", {
          method: "POST",
          headers: {
            host: "blogexpo.vercel.app",
            origin: "null",
          },
        }),
        { pathname: "/api/sites", appUrl: "https://blogexpo.vercel.app" },
      ),
    ).toEqual({ allowed: false, reason: "null_origin" });

    expect(
      checkSameOriginCsrf(
        new Request("https://blogexpo.vercel.app/api/sites/123/posts", {
          method: "PATCH",
          headers: {
            host: "blogexpo.vercel.app",
            origin: "https://evil.example",
          },
        }),
        { pathname: "/api/sites/123/posts", appUrl: "https://blogexpo.vercel.app" },
      ),
    ).toEqual({ allowed: false, reason: "origin_mismatch" });
  });

  it("allows matching app/tenant origins and exempts HMAC webhooks & RFC 8058 unsubscribe", () => {
    expect(
      checkSameOriginCsrf(
        new Request("https://acme.blogexpo.app/api/public/comments", {
          method: "POST",
          headers: {
            host: "acme.blogexpo.app",
            origin: "https://acme.blogexpo.app",
            "sec-fetch-site": "same-origin",
          },
        }),
        { pathname: "/api/public/comments", appUrl: "https://blogexpo.app" },
      ),
    ).toEqual({ allowed: true });

    expect(
      checkSameOriginCsrf(
        new Request("https://blogexpo.vercel.app/api/webhooks/razorpay", {
          method: "POST",
          headers: {
            host: "blogexpo.vercel.app",
            origin: "https://api.razorpay.com",
          },
        }),
        { pathname: "/api/webhooks/razorpay", appUrl: "https://blogexpo.vercel.app" },
      ),
    ).toEqual({ allowed: true });

    expect(
      checkSameOriginCsrf(
        new Request("https://acme.blogexpo.app/api/public/unsubscribe", {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        }),
        { pathname: "/api/public/unsubscribe", appUrl: "https://blogexpo.app" },
      ),
    ).toEqual({ allowed: true });
  });
});
