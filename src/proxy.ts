import { type NextRequest, NextResponse } from "next/server";
import { isValidCustomDomainHostname } from "@/lib/domains/validation";
import {
  extractSiteSlugFromHost,
  isPlatformPath,
} from "@/lib/public/hosts";
import { checkSameOriginCsrf } from "@/lib/security/csrf";

async function resolveCustomDomainSlug(
  request: NextRequest,
  host: string,
  rootDomain: string,
): Promise<string | null> {
  const hostname = host.split(":")[0] ?? "";
  if (!isValidCustomDomainHostname(hostname, rootDomain)) {
    return null;
  }

  try {
    const resolveUrl = new URL("/api/domains/resolve", request.url);
    resolveUrl.searchParams.set("host", hostname);
    const response = await fetch(resolveUrl, {
      signal: AbortSignal.timeout(1500),
      headers: { "x-blogexpo-internal": "1" },
    });
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { siteSlug?: unknown };
    return typeof body.siteSlug === "string" && body.siteSlug.length > 0
      ? body.siteSlug
      : null;
  } catch {
    return null;
  }
}

/**
 * Lightweight Next.js 16 Proxy for subdomain and verified custom-domain routing.
 * Never performs authorization — only maps validated tenant hosts onto the
 * public `/sites/{slug}/...` App Router subtree.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const csrf = checkSameOriginCsrf(request, {
      pathname,
      appUrl: process.env.APP_URL,
      betterAuthUrl: process.env.BETTER_AUTH_URL,
    });
    if (!csrf.allowed) {
      return NextResponse.json(
        { error: "Cross-site request blocked" },
        { status: 403 },
      );
    }
    return NextResponse.next();
  }

  if (isPlatformPath(pathname) || pathname.startsWith("/sites/")) {
    return NextResponse.next();
  }

  const host = request.headers.get("host");
  if (!host) {
    return NextResponse.next();
  }

  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
  let siteSlug = extractSiteSlugFromHost(host, rootDomain);
  if (!siteSlug) {
    siteSlug = await resolveCustomDomainSlug(request, host, rootDomain);
  }
  if (!siteSlug) {
    return NextResponse.next();
  }

  const rewriteUrl = request.nextUrl.clone();
  const targetPath = pathname === "/sitemap.xml" ? "/sitemap-xml" : pathname;
  rewriteUrl.pathname =
    targetPath === "/" ? `/sites/${siteSlug}` : `/sites/${siteSlug}${targetPath}`;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-blogexpo-site-slug", siteSlug);

  return NextResponse.rewrite(rewriteUrl, {
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    // Skip Next.js internals and static assets.
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
