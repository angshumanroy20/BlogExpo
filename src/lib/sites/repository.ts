import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import {
  auditLogs,
  siteInvitations,
  siteMembers,
  sites,
  user,
} from "@/db/schema";
import {
  AuthorizationError,
  type AuthContext,
  canManageTargetRole,
  requireAuthenticated,
  requirePermission,
} from "@/lib/authz";
import { HttpError } from "@/lib/http";
import {
  type AssignableNonOwnerRole,
  isSiteRole,
  type SiteRole,
} from "@/lib/permissions";
import {
  RESERVED_SITE_SLUGS,
  type CreateSiteInput,
  type UpdateSiteSettingsInput,
} from "@/lib/sites/validation";

export type AppDb = ReturnType<typeof getDb>;

export interface UserSiteSummary {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  accentColor: string | null;
  role: SiteRole;
  createdAt: Date;
}

export interface SiteMemberSummary {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: SiteRole;
  createdAt: Date;
}

export interface PublicSiteSummary {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  accentColor: string | null;
}

export interface AuditLogSummary {
  id: string;
  siteId: string;
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export async function getSiteAuthContext(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<AuthContext | null> {
  if (!userId) {
    return null;
  }

  const rows = await db
    .select({
      siteId: siteMembers.organizationId,
      userId: siteMembers.userId,
      role: siteMembers.role,
    })
    .from(siteMembers)
    .where(
      and(eq(siteMembers.organizationId, siteId), eq(siteMembers.userId, userId)),
    )
    .limit(1);

  const row = rows[0];
  if (!row || !isSiteRole(row.role)) {
    return null;
  }

  return {
    siteId: row.siteId,
    userId: row.userId,
    role: row.role,
  };
}

export async function requireSiteContext(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<AuthContext> {
  const authedUserId = requireAuthenticated(userId);
  const ctx = await getSiteAuthContext(db, siteId, authedUserId);
  if (!ctx) {
    // Do not distinguish non-existent site from another tenant's site.
    throw new AuthorizationError(403, "Forbidden");
  }
  return ctx;
}

export async function listUserSites(
  db: AppDb,
  userId: string | null | undefined,
): Promise<UserSiteSummary[]> {
  const authedUserId = requireAuthenticated(userId);

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      slug: sites.slug,
      tagline: sites.tagline,
      accentColor: sites.accentColor,
      role: siteMembers.role,
      createdAt: sites.createdAt,
    })
    .from(siteMembers)
    .innerJoin(sites, eq(siteMembers.organizationId, sites.id))
    .where(and(eq(siteMembers.userId, authedUserId), isNull(sites.deletedAt)))
    .orderBy(desc(sites.createdAt));

  return rows.flatMap((row) =>
    isSiteRole(row.role) ? [{ ...row, role: row.role }] : [],
  );
}

export async function getSiteBySlugPublic(
  db: AppDb,
  slug: string,
): Promise<PublicSiteSummary | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized || RESERVED_SITE_SLUGS.has(normalized)) {
    return null;
  }

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      slug: sites.slug,
      tagline: sites.tagline,
      accentColor: sites.accentColor,
    })
    .from(sites)
    .where(and(eq(sites.slug, normalized), isNull(sites.deletedAt)))
    .limit(1);

  return rows[0] ?? null;
}

export async function createSiteWithOwner(
  db: AppDb,
  userId: string | null | undefined,
  input: CreateSiteInput,
): Promise<UserSiteSummary> {
  const authedUserId = requireAuthenticated(userId);

  return db.transaction(async (tx) => {
    const insertedSites = await tx
      .insert(sites)
      .values({
        name: input.name,
        slug: input.slug,
      })
      .returning({
        id: sites.id,
        name: sites.name,
        slug: sites.slug,
        tagline: sites.tagline,
        accentColor: sites.accentColor,
        createdAt: sites.createdAt,
      });

    const createdSite = insertedSites[0];
    if (!createdSite) {
      throw new HttpError(500, "Failed to create site");
    }

    await tx.insert(siteMembers).values({
      organizationId: createdSite.id,
      userId: authedUserId,
      role: "owner",
    });

    await tx.insert(auditLogs).values({
      siteId: createdSite.id,
      actorUserId: authedUserId,
      action: "site.created",
      targetType: "site",
      targetId: createdSite.id,
      metadata: { slug: createdSite.slug },
    });

    return {
      ...createdSite,
      role: "owner",
    };
  });
}

export async function getSiteDetailsForMember(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<UserSiteSummary> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:read_private");

  const rows = await db
    .select({
      id: sites.id,
      name: sites.name,
      slug: sites.slug,
      tagline: sites.tagline,
      accentColor: sites.accentColor,
      createdAt: sites.createdAt,
    })
    .from(sites)
    .where(and(eq(sites.id, ctx.siteId), isNull(sites.deletedAt)))
    .limit(1);

  const site = rows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  return {
    ...site,
    role: ctx.role,
  };
}

export async function updateSiteSettings(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  input: UpdateSiteSettingsInput,
): Promise<UserSiteSummary> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const patch: Partial<typeof sites.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.tagline !== undefined) {
    patch.tagline = input.tagline;
  }
  if (input.accentColor !== undefined) {
    patch.accentColor = input.accentColor;
  }

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(sites)
      .set(patch)
      .where(eq(sites.id, ctx.siteId))
      .returning({
        id: sites.id,
        name: sites.name,
        slug: sites.slug,
        tagline: sites.tagline,
        accentColor: sites.accentColor,
        createdAt: sites.createdAt,
      });

    const site = updated[0];
    if (!site) {
      throw new HttpError(404, "Site not found");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "site.settings_updated",
      targetType: "site",
      targetId: ctx.siteId,
      metadata: { updatedFields: Object.keys(patch) },
    });

    return {
      ...site,
      role: ctx.role,
    };
  });
}

export async function deleteSiteWithConfirmation(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  confirmSlug: string,
): Promise<{ deletedSiteId: string }> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:delete");

  const rows = await db
    .select({ id: sites.id, slug: sites.slug })
    .from(sites)
    .where(and(eq(sites.id, ctx.siteId), isNull(sites.deletedAt)))
    .limit(1);

  const site = rows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }
  if (site.slug !== confirmSlug.trim().toLowerCase()) {
    throw new HttpError(400, "Confirmation slug does not match site slug");
  }

  await db.delete(sites).where(eq(sites.id, ctx.siteId));
  return { deletedSiteId: site.id };
}

export async function listSiteMembers(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<SiteMemberSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "member:list");

  const rows = await db
    .select({
      id: siteMembers.id,
      userId: siteMembers.userId,
      name: user.name,
      email: user.email,
      role: siteMembers.role,
      createdAt: siteMembers.createdAt,
    })
    .from(siteMembers)
    .innerJoin(user, eq(siteMembers.userId, user.id))
    .where(eq(siteMembers.organizationId, ctx.siteId))
    .orderBy(siteMembers.createdAt);

  return rows.flatMap((row) =>
    isSiteRole(row.role) ? [{ ...row, role: row.role }] : [],
  );
}

export async function updateSiteMemberRole(
  db: AppDb,
  siteId: string,
  actorUserId: string | null | undefined,
  memberId: string,
  nextRole: AssignableNonOwnerRole,
): Promise<{ id: string; role: AssignableNonOwnerRole }> {
  const ctx = await requireSiteContext(db, siteId, actorUserId);

  const rows = await db
    .select({
      id: siteMembers.id,
      userId: siteMembers.userId,
      role: siteMembers.role,
    })
    .from(siteMembers)
    .where(
      and(
        eq(siteMembers.id, memberId),
        eq(siteMembers.organizationId, ctx.siteId),
      ),
    )
    .limit(1);

  const target = rows[0];
  if (!target || !isSiteRole(target.role)) {
    throw new HttpError(404, "Member not found");
  }

  requirePermission(ctx, "member:update_role", { targetRole: target.role });
  if (!canManageTargetRole(ctx.role, nextRole)) {
    throw new AuthorizationError(403, "Cannot assign requested role");
  }

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(siteMembers)
      .set({ role: nextRole })
      .where(
        and(
          eq(siteMembers.id, memberId),
          eq(siteMembers.organizationId, ctx.siteId),
        ),
      )
      .returning({ id: siteMembers.id, role: siteMembers.role });

    const row = updated[0];
    if (!row) {
      throw new HttpError(404, "Member not found");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "member.role_updated",
      targetType: "site_member",
      targetId: memberId,
      metadata: {
        previousRole: target.role,
        nextRole,
      },
    });

    return { id: row.id, role: nextRole };
  });
}

export async function removeSiteMember(
  db: AppDb,
  siteId: string,
  actorUserId: string | null | undefined,
  memberId: string,
): Promise<{ removedMemberId: string }> {
  const ctx = await requireSiteContext(db, siteId, actorUserId);

  const rows = await db
    .select({
      id: siteMembers.id,
      userId: siteMembers.userId,
      role: siteMembers.role,
    })
    .from(siteMembers)
    .where(
      and(
        eq(siteMembers.id, memberId),
        eq(siteMembers.organizationId, ctx.siteId),
      ),
    )
    .limit(1);

  const target = rows[0];
  if (!target || !isSiteRole(target.role)) {
    throw new HttpError(404, "Member not found");
  }

  requirePermission(ctx, "member:remove", { targetRole: target.role });

  return db.transaction(async (tx) => {
    await tx
      .delete(siteMembers)
      .where(
        and(
          eq(siteMembers.id, memberId),
          eq(siteMembers.organizationId, ctx.siteId),
        ),
      );

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "member.removed",
      targetType: "site_member",
      targetId: memberId,
      metadata: { removedRole: target.role },
    });

    return { removedMemberId: memberId };
  });
}

export async function createSiteInvitation(
  db: AppDb,
  siteId: string,
  actorUserId: string | null | undefined,
  email: string,
  role: AssignableNonOwnerRole,
): Promise<{
  id: string;
  email: string;
  role: AssignableNonOwnerRole;
  status: string;
  expiresAt: Date;
  createdAt: Date;
}> {
  const ctx = await requireSiteContext(db, siteId, actorUserId);
  requirePermission(ctx, "member:invite", { targetRole: role });

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const normalizedEmail = email.trim().toLowerCase();

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(siteInvitations)
      .values({
        organizationId: ctx.siteId,
        email: normalizedEmail,
        role,
        status: "pending",
        expiresAt,
        inviterId: ctx.userId,
      })
      .returning({
        id: siteInvitations.id,
        email: siteInvitations.email,
        role: siteInvitations.role,
        status: siteInvitations.status,
        expiresAt: siteInvitations.expiresAt,
        createdAt: siteInvitations.createdAt,
      });

    const invitation = inserted[0];
    if (!invitation) {
      throw new HttpError(500, "Failed to create invitation");
    }

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "member.invited",
      targetType: "site_invitation",
      targetId: invitation.id,
      metadata: { role },
    });

    return {
      ...invitation,
      role,
    };
  });
}

export async function cancelSiteInvitation(
  db: AppDb,
  siteId: string,
  actorUserId: string | null | undefined,
  invitationId: string,
): Promise<{ canceledInvitationId: string }> {
  const ctx = await requireSiteContext(db, siteId, actorUserId);

  const rows = await db
    .select({
      id: siteInvitations.id,
      role: siteInvitations.role,
      status: siteInvitations.status,
    })
    .from(siteInvitations)
    .where(
      and(
        eq(siteInvitations.id, invitationId),
        eq(siteInvitations.organizationId, ctx.siteId),
      ),
    )
    .limit(1);

  const invitation = rows[0];
  if (!invitation || !isSiteRole(invitation.role)) {
    throw new HttpError(404, "Invitation not found");
  }
  requirePermission(ctx, "member:invite", { targetRole: invitation.role });
  if (invitation.status !== "pending") {
    throw new HttpError(409, "Only pending invitations can be canceled");
  }

  return db.transaction(async (tx) => {
    await tx
      .update(siteInvitations)
      .set({ status: "canceled" })
      .where(
        and(
          eq(siteInvitations.id, invitationId),
          eq(siteInvitations.organizationId, ctx.siteId),
        ),
      );

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "member.invitation_canceled",
      targetType: "site_invitation",
      targetId: invitationId,
      metadata: { role: invitation.role },
    });

    return { canceledInvitationId: invitationId };
  });
}

export async function acceptSiteInvitation(
  db: AppDb,
  invitationId: string,
  userId: string | null | undefined,
  userEmail: string | null | undefined,
  now: Date = new Date(),
): Promise<{ siteId: string; role: SiteRole }> {
  const authedUserId = requireAuthenticated(userId);
  if (!userEmail) {
    throw new AuthorizationError(403, "Verified account email required");
  }

  const rows = await db
    .select({
      id: siteInvitations.id,
      siteId: siteInvitations.organizationId,
      email: siteInvitations.email,
      role: siteInvitations.role,
      status: siteInvitations.status,
      expiresAt: siteInvitations.expiresAt,
    })
    .from(siteInvitations)
    .where(eq(siteInvitations.id, invitationId))
    .limit(1);

  const invitation = rows[0];
  if (!invitation || !isSiteRole(invitation.role) || invitation.role === "owner") {
    throw new HttpError(404, "Invitation not found");
  }

  if (invitation.email.trim().toLowerCase() !== userEmail.trim().toLowerCase()) {
    throw new AuthorizationError(403, "Invitation does not match your email");
  }

  if (invitation.status !== "pending") {
    throw new HttpError(409, "Invitation is no longer active");
  }

  if (invitation.expiresAt.getTime() <= now.getTime()) {
    throw new HttpError(400, "Invitation has expired");
  }

  const invitedRole = invitation.role;
  return db.transaction(async (tx) => {
    await tx
      .insert(siteMembers)
      .values({
        organizationId: invitation.siteId,
        userId: authedUserId,
        role: invitedRole,
      })
      .onConflictDoNothing();

    await tx
      .update(siteInvitations)
      .set({ status: "accepted" })
      .where(
        and(
          eq(siteInvitations.id, invitation.id),
          eq(siteInvitations.organizationId, invitation.siteId),
        ),
      );

    await tx.insert(auditLogs).values({
      siteId: invitation.siteId,
      actorUserId: authedUserId,
      action: "member.invitation_accepted",
      targetType: "site_invitation",
      targetId: invitation.id,
      metadata: { role: invitedRole },
    });

    return { siteId: invitation.siteId, role: invitedRole };
  });
}

export async function listPendingSiteInvitations(
  db: AppDb,
  siteId: string,
  actorUserId: string | null | undefined,
): Promise<
  Array<{
    id: string;
    email: string;
    role: string;
    status: string;
    expiresAt: Date;
    createdAt: Date;
  }>
> {
  const ctx = await requireSiteContext(db, siteId, actorUserId);
  requirePermission(ctx, "member:invite");

  return db
    .select({
      id: siteInvitations.id,
      email: siteInvitations.email,
      role: siteInvitations.role,
      status: siteInvitations.status,
      expiresAt: siteInvitations.expiresAt,
      createdAt: siteInvitations.createdAt,
    })
    .from(siteInvitations)
    .where(eq(siteInvitations.organizationId, ctx.siteId))
    .orderBy(desc(siteInvitations.createdAt));
}

export async function listSiteAuditLogs(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  limit = 50,
): Promise<AuditLogSummary[]> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:view_audit_log");

  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);

  return db
    .select({
      id: auditLogs.id,
      siteId: auditLogs.siteId,
      actorUserId: auditLogs.actorUserId,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(eq(auditLogs.siteId, ctx.siteId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(safeLimit);
}
