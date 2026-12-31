import { z } from "zod";
import { sanitizeRelativeRedirectPath } from "@/lib/public/hosts";

export const recordPageViewSchema = z
  .object({
    path: z.string().trim().min(1).max(300),
    postSlug: z.string().trim().min(1).max(160).optional().nullable(),
    referrer: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const ANALYTICS_RANGES = [7, 30, 90] as const;
export type AnalyticsRangeDays = (typeof ANALYTICS_RANGES)[number];

export function parseAnalyticsRangeDays(raw: string | null | undefined): AnalyticsRangeDays {
  if (raw === "7") return 7;
  if (raw === "90") return 90;
  return 30;
}

const BOT_UA_PATTERN =
  /(?:\bbot\b|googlebot|bingbot|duckduckbot|yandexbot|baiduspider|applebot|twitterbot|crawler|spider|slurp|mediapartners|facebookexternalhit|linkedinbot|embedly|quora|pinterest|slackbot|whatsapp|telegrambot|discordbot|headlesschrome|lighthouse|\bcurl\b|\bwget\b|python-requests|go-http-client|uptime)/i;

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) {
    return false;
  }
  return BOT_UA_PATTERN.test(userAgent);
}

export function shouldRespectPrivacySignal(headers: Headers): boolean {
  return headers.get("dnt") === "1" || headers.get("sec-gpc") === "1";
}

export function normalizeAnalyticsPath(rawPath: string): string | null {
  const withoutQuery = rawPath.split(/[?#]/, 1)[0] ?? "";
  const safe = sanitizeRelativeRedirectPath(withoutQuery);
  if (!safe || safe.length > 300) {
    return null;
  }
  return safe === "/" ? "/" : safe.replace(/\/+$/, "");
}

/**
 * Strips referrer URL down to its lowercase external hostname (zero paths,
 * query strings, or tracking params stored). Returns "" for direct/self hits.
 */
export function normalizeReferrerHost(
  rawReferrer: string | null | undefined,
  currentHostHeader: string | null | undefined,
): string {
  if (!rawReferrer || !rawReferrer.trim()) {
    return "";
  }
  try {
    const parsed = new URL(rawReferrer.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    const refHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!refHost || refHost === "localhost" || refHost.endsWith(".localhost")) {
      return "";
    }
    const currentHost = (currentHostHeader ?? "")
      .split(":")[0]
      ?.trim()
      .toLowerCase()
      .replace(/^www\./, "");
    if (currentHost && refHost === currentHost) {
      return "";
    }
    return refHost.slice(0, 120);
  } catch {
    return "";
  }
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
