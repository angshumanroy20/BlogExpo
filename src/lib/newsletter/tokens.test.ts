import { describe, expect, it } from "vitest";
import {
  deriveNewsletterUnsubscribeToken,
  escapeEmailHtml,
  generateOpaqueToken,
  hashOpaqueToken,
  verifyBearerSecret,
} from "./tokens";

describe("newsletter tokens & security helpers", () => {
  it("generates unique opaque tokens and stable SHA-256 hashes", () => {
    const t1 = generateOpaqueToken();
    const t2 = generateOpaqueToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(hashOpaqueToken(t1)).toBe(hashOpaqueToken(t1));
    expect(hashOpaqueToken(t1)).not.toBe(t1);
  });

  it("derives tenant-isolated deterministic unsubscribe HMAC tokens", () => {
    const secret = "s".repeat(32);
    const a1 = deriveNewsletterUnsubscribeToken("site-a", "sub-1", secret);
    const a2 = deriveNewsletterUnsubscribeToken("site-a", "sub-1", secret);
    const b1 = deriveNewsletterUnsubscribeToken("site-b", "sub-1", secret);
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b1);
  });

  it("verifies bearer cron secret in constant time and escapes email HTML", () => {
    expect(verifyBearerSecret("Bearer abcdefghijklmnop", "abcdefghijklmnop")).toBe(true);
    expect(verifyBearerSecret("Bearer wrong", "abcdefghijklmnop")).toBe(false);
    expect(verifyBearerSecret(null, "abcdefghijklmnop")).toBe(false);
    expect(verifyBearerSecret("Bearer abcdefghijklmnop", undefined)).toBe(false);
    expect(escapeEmailHtml('<script>"x"</script>')).toBe(
      "&lt;script&gt;&quot;x&quot;&lt;/script&gt;",
    );
  });
});
