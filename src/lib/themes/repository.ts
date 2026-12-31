import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { auditLogs, sites } from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import { resolveThemeConfig, type SiteThemeConfig } from "./contract";

export async function getSiteThemeConfig(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<{
  siteId: string;
  siteName: string;
  siteSlug: string;
  siteTagline: string | null;
  themeConfig: SiteThemeConfig;
}> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      slug: sites.slug,
      tagline: sites.tagline,
      accentColor: sites.accentColor,
      themeConfig: sites.themeConfig,
    })
    .from(sites)
    .where(and(eq(sites.id, ctx.siteId), isNull(sites.deletedAt)))
    .limit(1);

  const site = rows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  return {
    siteId: site.id,
    siteName: site.name,
    siteSlug: site.slug,
    siteTagline: site.tagline,
    themeConfig: resolveThemeConfig(site.themeConfig, site.accentColor),
  };
}

export async function updateSiteThemeConfig(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  config: SiteThemeConfig,
): Promise<{ siteSlug: string; themeConfig: SiteThemeConfig }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(sites)
      .set({
        accentColor: config.accentColor,
        themeConfig: config,
        updatedAt: new Date(),
      })
      .where(and(eq(sites.id, ctx.siteId), isNull(sites.deletedAt)))
      .returning({
        slug: sites.slug,
      });

    const row = updated[0];
    if (!row) {
      throw new HttpError(404, "Site not found");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "site.theme_updated",
      targetType: "site",
      targetId: ctx.siteId,
      metadata: {
        themeId: config.themeId,
        fontPairing: config.fontPairing,
        homepageLayout: config.homepageLayout,
      },
    });

    return {
      siteSlug: row.slug,
      themeConfig: config,
    };
  });
}
