import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { auditLogs, siteDomains, sites } from "@/db/schema";
import { getEnv } from "@/env";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  getCustomDomainSslProvider,
  VERCEL_RECOMMENDED_APEX_IP,
  VERCEL_RECOMMENDED_CNAME,
  verifyDomainOwnershipTxt,
} from "./provider";
import {
  buildDnsInstructions,
  type DnsInstructionRecords,
  normalizeHostname,
} from "./validation";

export interface SiteDomainItem {
  id: string;
  siteId: string;
  hostname: string;
  isPrimary: boolean;
  status: string;
  sslStatus: string;
  sslProvider: string;
  lastError: string | null;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  dns: DnsInstructionRecords;
}

function getRoutingTargets(): {
  cnameTarget: string;
  apexIpv4Target?: string;
} {
  const env = getEnv();
  const isVercel = Boolean(env.VERCEL_API_TOKEN && env.VERCEL_PROJECT_ID);
  if (env.CUSTOM_DOMAIN_CNAME_TARGET) {
    return {
      cnameTarget: env.CUSTOM_DOMAIN_CNAME_TARGET,
      ...(isVercel ? { apexIpv4Target: VERCEL_RECOMMENDED_APEX_IP } : {}),
    };
  }
  if (isVercel) {
    return {
      cnameTarget: VERCEL_RECOMMENDED_CNAME,
      apexIpv4Target: VERCEL_RECOMMENDED_APEX_IP,
    };
  }
  return {
    cnameTarget: `domains.${env.ROOT_DOMAIN.split(":")[0] ?? "localhost"}`,
  };
}

function formatDomain(row: typeof siteDomains.$inferSelect): SiteDomainItem {
  const targets = getRoutingTargets();
  return {
    id: row.id,
    siteId: row.siteId,
    hostname: row.hostname,
    isPrimary: row.isPrimary,
    status: row.status,
    sslStatus: row.sslStatus,
    sslProvider: row.sslProvider,
    lastError: row.lastError,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    dns: buildDnsInstructions(
      row.hostname,
      row.verificationToken,
      targets.cnameTarget,
      targets.apexIpv4Target,
    ),
  };
}

export async function listSiteDomains(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<{
  domains: SiteDomainItem[];
  activeProvider: "vercel" | "cloudflare" | "manual";
}> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const rows = await db
    .select()
    .from(siteDomains)
    .where(eq(siteDomains.siteId, ctx.siteId))
    .orderBy(desc(siteDomains.createdAt));

  const provider = getCustomDomainSslProvider();
  return {
    domains: rows.map(formatDomain),
    activeProvider: provider.name,
  };
}

export async function addSiteDomain(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  hostname: string,
): Promise<SiteDomainItem> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const normalized = normalizeHostname(hostname);
  const existing = await db
    .select({ id: siteDomains.id })
    .from(siteDomains)
    .where(eq(siteDomains.hostname, normalized))
    .limit(1);

  if (existing[0]) {
    throw new HttpError(409, "This domain is already connected to a site");
  }

  const verificationToken = randomBytes(18).toString("base64url");
  const provider = getCustomDomainSslProvider();

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(siteDomains)
      .values({
        siteId: ctx.siteId,
        hostname: normalized,
        verificationToken,
        status: "pending_verification",
        sslStatus: provider.name === "manual" ? "manual" : "pending",
        sslProvider: provider.name,
      })
      .returning();

    if (!inserted) {
      throw new HttpError(500, "Failed to add custom domain");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "domain.added",
      targetType: "domain",
      targetId: inserted.id,
      metadata: { hostname: normalized, provider: provider.name },
    });

    return formatDomain(inserted);
  });
}

export async function verifySiteDomain(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  domainId: string,
): Promise<SiteDomainItem> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const rows = await db
    .select()
    .from(siteDomains)
    .where(
      and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
    )
    .limit(1);

  const domain = rows[0];
  if (!domain) {
    throw new HttpError(404, "Domain not found");
  }

  const now = new Date();
  const ownershipOk = await verifyDomainOwnershipTxt(
    domain.hostname,
    domain.verificationToken,
  );
  if (!ownershipOk) {
    const [updated] = await db
      .update(siteDomains)
      .set({
        status: "failed",
        lastError: `TXT record not found yet at _blogexpo-verify.${domain.hostname}. Wait for DNS propagation and retry.`,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(
        and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
      )
      .returning();
    return formatDomain(updated ?? domain);
  }

  const provider = getCustomDomainSslProvider();
  const sslResult = await provider.provisionDomain(domain.hostname);
  const nextStatus = sslResult.sslStatus === "active" ? "active" : "verified";

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(siteDomains)
      .set({
        status: nextStatus,
        sslStatus: sslResult.sslStatus,
        sslProvider: sslResult.provider,
        providerDomainId: sslResult.providerDomainId,
        lastError: sslResult.error ?? null,
        verifiedAt: domain.verifiedAt ?? now,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(
        and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
      )
      .returning();

    if (!updated) {
      throw new HttpError(404, "Domain not found");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "domain.verified",
      targetType: "domain",
      targetId: domainId,
      metadata: {
        hostname: domain.hostname,
        sslProvider: sslResult.provider,
        sslStatus: sslResult.sslStatus,
      },
    });

    return formatDomain(updated);
  });
}

export async function refreshSiteDomainSsl(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  domainId: string,
): Promise<SiteDomainItem> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const rows = await db
    .select()
    .from(siteDomains)
    .where(
      and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
    )
    .limit(1);

  const domain = rows[0];
  if (!domain) {
    throw new HttpError(404, "Domain not found");
  }
  if (!domain.verifiedAt) {
    throw new HttpError(
      400,
      "Verify DNS ownership before checking SSL status.",
    );
  }

  const provider = getCustomDomainSslProvider();
  const sslResult = await provider.checkSslStatus(
    domain.hostname,
    domain.providerDomainId,
  );
  const now = new Date();
  const nextStatus = sslResult.sslStatus === "active" ? "active" : domain.status;

  const [updated] = await db
    .update(siteDomains)
    .set({
      status: nextStatus,
      sslStatus: sslResult.sslStatus,
      sslProvider: sslResult.provider,
      providerDomainId: sslResult.providerDomainId,
      lastError: sslResult.error ?? null,
      lastCheckedAt: now,
      updatedAt: now,
    })
    .where(
      and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
    )
    .returning();

  return formatDomain(updated ?? domain);
}

export async function deleteSiteDomain(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  domainId: string,
): Promise<{ deletedDomainId: string; hostname: string }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const rows = await db
    .select()
    .from(siteDomains)
    .where(
      and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
    )
    .limit(1);

  const domain = rows[0];
  if (!domain) {
    throw new HttpError(404, "Domain not found");
  }

  const provider = getCustomDomainSslProvider();
  await provider.removeDomain(domain.hostname, domain.providerDomainId);

  return db.transaction(async (tx) => {
    await tx
      .delete(siteDomains)
      .where(
        and(eq(siteDomains.id, domainId), eq(siteDomains.siteId, ctx.siteId)),
      );

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "domain.removed",
      targetType: "domain",
      targetId: domainId,
      metadata: { hostname: domain.hostname },
    });

    return { deletedDomainId: domainId, hostname: domain.hostname };
  });
}

/**
 * Public custom-domain host resolution. Strictly returns a site slug ONLY for
 * verified/active custom domains on non-deleted sites — exposes zero private data.
 */
export async function resolveVerifiedSiteSlugByHostname(
  db: AppDb,
  rawHostname: string,
): Promise<string | null> {
  const hostname = normalizeHostname(rawHostname);
  const rows = await db
    .select({ slug: sites.slug })
    .from(siteDomains)
    .innerJoin(sites, eq(siteDomains.siteId, sites.id))
    .where(
      and(
        eq(siteDomains.hostname, hostname),
        inArray(siteDomains.status, ["verified", "active"]),
        isNull(sites.deletedAt),
      ),
    )
    .limit(1);

  return rows[0]?.slug ?? null;
}
