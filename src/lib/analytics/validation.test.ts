import { describe, expect, it } from "vitest";
import {
  isBotUserAgent,
  normalizeAnalyticsPath,
  normalizeReferrerHost,
  shouldRespectPrivacySignal,
} from "./validation";

describe("privacy-friendly analytics helpers", () => {
  it("strips paths/queries from referrers and drops self/local referrers", () => {
    expect(
      normalizeReferrerHost(
        "https://www.news.ycombinator.com/item?id=12345",
        "acme-notes.blogexpo.app",
      ),
    ).toBe("news.ycombinator.com");

    expect(
      normalizeReferrerHost(
        "https://acme-notes.blogexpo.app/other-post",
        "acme-notes.blogexpo.app",
      ),
    ).toBe("");

    expect(
      normalizeReferrerHost(
        "http://acme-notes.localhost:3000/",
        "acme-notes.localhost:3000",
      ),
    ).toBe("");

    expect(normalizeReferrerHost("not-a-url", "acme-notes.blogexpo.app")).toBe("");
  });

  it("normalizes safe relative paths and rejects protocol-relative values", () => {
    expect(normalizeAnalyticsPath("/faster-blog/?utm_source=x#top")).toBe(
      "/faster-blog",
    );
    expect(normalizeAnalyticsPath("/")).toBe("/");
    expect(normalizeAnalyticsPath("//evil.example/x")).toBeNull();
  });

  it("detects bots and respects DNT / Sec-GPC headers", () => {
    expect(isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBotUserAgent("Chrome-Lighthouse")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 Firefox/135.0")).toBe(false);

    expect(shouldRespectPrivacySignal(new Headers({ dnt: "1" }))).toBe(true);
    expect(shouldRespectPrivacySignal(new Headers({ "sec-gpc": "1" }))).toBe(true);
    expect(shouldRespectPrivacySignal(new Headers())).toBe(false);
  });
});
