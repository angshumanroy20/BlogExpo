import { RESERVED_SITE_SLUGS, siteSlugSchema } from "@/lib/sites/validation";

function stripPort(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith("[")) {
    const closeBracket = trimmed.indexOf("]");
    return closeBracket === -1 ? trimmed : trimmed.slice(0, closeBracket + 1);
  }
  const colonIdx = trimmed.indexOf(":");
  return colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
}

function isIpLiteral(hostname: string): boolean {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return true;
  }
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
}

/**
 * Extracts a validated single-label tenant subdomain slug from the Host header.
 * Returns null for the root platform domain, IP literals, reserved slugs,
 * nested subdomains, or malformed hosts.
 */
export function extractSiteSlugFromHost(
  hostHeader: string | null | undefined,
  rootDomain: string,
): string | null {
  if (!hostHeader || !rootDomain) {
    return null;
  }

  const hostname = stripPort(hostHeader);
  const rootHostname = stripPort(rootDomain);
  if (!hostname || !rootHostname || isIpLiteral(hostname)) {
    return null;
  }

  if (hostname === rootHostname || hostname === `www.${rootHostname}`) {
    return null;
  }

  const suffix = `.${rootHostname}`;
  if (!hostname.endsWith(suffix)) {
    return null;
  }

  const subdomain = hostname.slice(0, -suffix.length);
  if (!subdomain || subdomain.includes(".")) {
    return null;
  }

  if (RESERVED_SITE_SLUGS.has(subdomain)) {
    return null;
  }

  const parsed = siteSlugSchema.safeParse(subdomain);
  return parsed.success ? parsed.data : null;
}

/**
 * Builds the canonical origin URL for a tenant subdomain.
 */
export function buildPublicSiteOrigin(
  siteSlug: string,
  rootDomain: string,
  appUrl: string,
): string {
  const rootHostname = stripPort(rootDomain);
  const isLocal =
    rootHostname === "localhost" ||
    rootHostname.endsWith(".localhost") ||
    isIpLiteral(rootHostname);
  const appUsesHttp = appUrl.trim().toLowerCase().startsWith("http://");
  const protocol = isLocal && appUsesHttp ? "http:" : "https:";
  return `${protocol}//${siteSlug}.${rootDomain.trim().toLowerCase()}`;
}

/**
 * Validates that a redirect destination is strictly a safe relative path
 * starting with a single slash (blocks protocol-relative // and javascript:).
 */
export function sanitizeRelativeRedirectPath(path: string): string | null {
  const trimmed = path.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Returns true if the pathname belongs to platform routes that must not be
 * rewritten into tenant public blog paths.
 */
export function isPlatformPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/invitations") ||
    pathname === "/sign-in" ||
    pathname.startsWith("/sign-in/") ||
    pathname === "/sign-up" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/verify-email" ||
    pathname === "/favicon.ico"
  );
}
