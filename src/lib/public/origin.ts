import "server-only";
import { getEnv } from "@/env";
import { buildPublicSiteOrigin } from "./hosts";

export function getPublicSiteOrigin(siteSlug: string): string {
  const env = getEnv();
  return buildPublicSiteOrigin(siteSlug, env.ROOT_DOMAIN, env.APP_URL);
}
