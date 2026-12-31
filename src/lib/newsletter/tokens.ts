import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Derives a deterministic, per-subscriber unsubscribe token using HMAC-SHA256
 * so newsletter emails can embed one-click unsubscribe links while PostgreSQL
 * stores only the SHA-256 hash (`subscribers.unsubscribe_token_hash`).
 */
export function deriveNewsletterUnsubscribeToken(
  siteId: string,
  subscriberId: string,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(`blogexpo:newsletter-unsub:${siteId}:${subscriberId}`, "utf8")
    .digest("base64url");
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function verifyBearerSecret(
  authHeader: string | null,
  expectedSecret: string | undefined,
): boolean {
  if (!expectedSecret || !authHeader) {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match?.[1]) {
    return false;
  }
  return safeEqualStrings(match[1], expectedSecret);
}

export function escapeEmailHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
