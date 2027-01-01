import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { isBlockedImportHostname, isPrivateOrReservedIp } from "./import/image-fetch";
import { isSafeHref, isSafeImageSrc } from "./posts/content";
import { getRequestClientKey, MemoryRateLimiter } from "./rate-limit";

describe("security audit regression suite", () => {
  it("F2 (High): blocks expanded IPv6 loopback, hex IPv4-mapped IPv6, NAT64, and trailing-dot metadata hosts (SSRF)", () => {
    expect(isPrivateOrReservedIp("0:0:0:0:0:0:0:1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:7f00:1")).toBe(true);
    expect(isPrivateOrReservedIp("0:0:0:0:0:ffff:7f00:1")).toBe(true);
    expect(isPrivateOrReservedIp("64:ff9b::127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("64:ff9b::7f00:1")).toBe(true);
    expect(isBlockedImportHostname("localhost.")).toBe(true);
    expect(isBlockedImportHostname("metadata.google.internal")).toBe(true);
    expect(isBlockedImportHostname("metadata.google.internal.")).toBe(true);
  });

  it("F4 (High): sends strict Content-Security-Policy directives beyond bare frame-ancestors", async () => {
    const headerGroups = await nextConfig.headers!();
    const globalHeaders = headerGroups.find((g) => g.source === "/(.*)")?.headers ?? [];
    const csp =
      globalHeaders.find((h) => h.key.toLowerCase() === "content-security-policy")
        ?.value ?? "";

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src");
    expect(csp).toContain("img-src");
    expect(csp).toContain("frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com");
    expect(csp).toContain("connect-src");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("F5 (Medium): rejects backslash-prefixed protocol-relative URLs (XSS / open redirect)", () => {
    expect(isSafeHref("/\\evil.example")).toBe(false);
    expect(isSafeHref("\\\\evil.example")).toBe(false);
    expect(isSafeImageSrc("/\\evil.example/a.png")).toBe(false);
    expect(isSafeHref("https://blogexpo.app/post")).toBe(true);
    expect(isSafeHref("/valid-path")).toBe(true);
  });

  it("F7 (Medium): bounds MemoryRateLimiter bucket count and evicts expired entries", () => {
    const limiter = new MemoryRateLimiter(50);
    const start = 1_000_000;
    for (let i = 0; i < 120; i += 1) {
      limiter.check(`ip:${i}`, 5, 1000, start);
    }
    expect(limiter.size()).toBeLessThanOrEqual(50);
  });

  it("F8 (Low): prefers edge-set x-real-ip over spoofable leftmost x-forwarded-for", () => {
    const req = new Request("https://blogexpo.vercel.app/api/public/comments", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 203.0.113.9",
        "x-real-ip": "203.0.113.9",
      },
    });
    expect(getRequestClientKey(req)).toBe("ip:203.0.113.9");
  });
});
