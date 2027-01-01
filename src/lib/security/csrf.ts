const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const CSRF_EXEMPT_PREFIXES = [
  "/api/auth/",
  "/api/webhooks/razorpay",
  "/api/internal/newsletter/process",
  "/api/public/unsubscribe",
  "/api/public/analytics/view",
] as const;

export function isCsrfExemptPath(pathname: string): boolean {
  return CSRF_EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export interface CsrfCheckResult {
  allowed: boolean;
  reason?: "cross_site_fetch" | "null_origin" | "origin_mismatch";
}

/**
 * Validates same-origin CSRF invariants for cookie-authenticated mutations.
 * Exempts machine-to-machine endpoints (HMAC webhooks, bearer cron, RFC 8058
 * one-click unsubscribe, Better Auth's own trustedOrigins handler).
 */
export function checkSameOriginCsrf(
  request: Request,
  options: {
    pathname: string;
    appUrl?: string;
    betterAuthUrl?: string;
  },
): CsrfCheckResult {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
    return { allowed: true };
  }
  if (!options.pathname.startsWith("/api/") || isCsrfExemptPath(options.pathname)) {
    return { allowed: true };
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return { allowed: false, reason: "cross_site_fetch" };
  }

  const rawOrigin = request.headers.get("origin");
  if (rawOrigin === null) {
    // Non-browser API clients / server-side tests omit Origin; browser cross-origin
    // mutations always send Origin (and Sec-Fetch-Site).
    return { allowed: true };
  }

  const normalizedOrigin = normalizeOrigin(rawOrigin);
  if (!normalizedOrigin) {
    return { allowed: false, reason: "null_origin" };
  }

  const allowedOrigins = new Set<string>();
  const appOrigin = normalizeOrigin(options.appUrl);
  const authOrigin = normalizeOrigin(options.betterAuthUrl);
  if (appOrigin) allowedOrigins.add(appOrigin);
  if (authOrigin) allowedOrigins.add(authOrigin);

  const host = request.headers.get("host")?.trim().toLowerCase();
  if (host) {
    const reqOriginHttp = normalizeOrigin(`http://${host}`);
    const reqOriginHttps = normalizeOrigin(`https://${host}`);
    if (reqOriginHttp) allowedOrigins.add(reqOriginHttp);
    if (reqOriginHttps) allowedOrigins.add(reqOriginHttps);
  }

  if (allowedOrigins.has(normalizedOrigin)) {
    return { allowed: true };
  }
  return { allowed: false, reason: "origin_mismatch" };
}
