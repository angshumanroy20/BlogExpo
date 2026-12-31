import "server-only";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { resolveVerifiedSiteSlugByHostname } from "@/lib/domains/repository";
import { extractSiteSlugFromHost } from "./hosts";

/**
 * Resolves the tenant site slug strictly from the validated `Host` header
 * (supporting both platform subdomains and verified custom domains).
 */
export async function resolvePublicSiteSlugFromRequest(
  request: Request,
): Promise<string | null> {
  const host = request.headers.get("host");
  if (!host) {
    return null;
  }
  const rootDomain = getEnv().ROOT_DOMAIN;
  const subSlug = extractSiteSlugFromHost(host, rootDomain);
  if (subSlug) {
    return subSlug;
  }
  const hostname = host.split(":")[0] ?? "";
  return resolveVerifiedSiteSlugByHostname(getDb(), hostname);
}
