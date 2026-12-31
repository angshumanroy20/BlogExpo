import { type NextRequest, NextResponse } from "next/server";
import {
  extractSiteSlugFromHost,
  isPlatformPath,
} from "@/lib/public/hosts";

/**
 * Lightweight Next.js 16 Proxy for subdomain-based tenant routing.
 * Never performs authorization — only maps `{slug}.{ROOT_DOMAIN}` requests
 * onto the public `/sites/{slug}/...` App Router subtree.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (isPlatformPath(pathname) || pathname.startsWith("/sites/")) {
    return NextResponse.next();
  }

  const host = request.headers.get("host");
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const siteSlug = extractSiteSlugFromHost(host, rootDomain);
  if (!siteSlug) {
    return NextResponse.next();
  }

  const rewriteUrl = request.nextUrl.clone();
  const targetPath =
    pathname === "/sitemap.xml" ? "/sitemap-xml" : pathname;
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
