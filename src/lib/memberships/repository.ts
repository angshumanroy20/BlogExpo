import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  auditLogs,
  membershipPlans,
  memberships,
  siteMembers,
  stripeWebhookEvents,
  user,
} from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  isMembershipStatus,
  type MembershipStatus,
  type StripeWebhookEventPayload,
  type UpsertMembershipPlanInput,
} from "./validation";

export interface PublicMembershipPlan {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  interval: "month" | "year";
  stripePriceId: string | null;
}

export interface ReaderMembershipState {
  status: MembershipStatus;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasCustomerId: boolean;
  isEntitled: boolean;
}

export interface MembershipDashboardData {
  plan: {
    id: string;
    name: string;
    description: string | null;
    priceCents: number;
    currency: string;
    interval: "month" | "year";
    stripePriceId: string | null;
    isActive: boolean;
  } | null;
  counts: {
    active: number;
    trialing: number;
    pastDue: number;
    canceled: number;
  };
  members: Array<{
    id: string;
    userName: string;
    userEmail: string;
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  }>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function asMetadataRecord(
  value: unknown,
): Record<string, string | undefined> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

function unixToDate(value: unknown): Date | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return new Date(value * 1000);
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeUuid(value: string | null | undefined): string | null {
  return value && UUID_REGEX.test(value) ? value : null;
}

export async function getSiteMembershipPlanForPublic(
  db: AppDb,
  siteId: string,
): Promise<PublicMembershipPlan | null> {
  const rows = await db
    .select({
      id: membershipPlans.id,
      name: membershipPlans.name,
      description: membershipPlans.description,
      priceCents: membershipPlans.priceCents,
      currency: membershipPlans.currency,
      interval: membershipPlans.interval,
      stripePriceId: membershipPlans.stripePriceId,
    })
    .from(membershipPlans)
    .where(
      and(
        eq(membershipPlans.siteId, siteId),
        eq(membershipPlans.isActive, true),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    ...row,
    interval: row.interval === "year" ? "year" : "month",
  };
}

/**
 * Authoritative server-side paywall entitlement check scoped to `site_id`.
 * Grants access to site team members OR readers with an active/trialing paid
 * membership whose period has not expired.
 */
export async function hasActiveSiteMembership(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!userId) {
    return false;
  }

  const teamRows = await db
    .select({ id: siteMembers.id })
    .from(siteMembers)
    .where(
      and(
        eq(siteMembers.organizationId, siteId),
        eq(siteMembers.userId, userId),
      ),
    )
    .limit(1);

  if (teamRows.length > 0) {
    return true;
  }

  const now = new Date();
  const rows = await db
    .select({
      status: memberships.status,
      currentPeriodEnd: memberships.currentPeriodEnd,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.siteId, siteId),
        eq(memberships.userId, userId),
        inArray(memberships.status, ["active", "trialing"]),
      ),
    )
    .limit(1);

  const membership = rows[0];
  if (!membership) {
    return false;
  }
  if (!membership.currentPeriodEnd) {
    return true;
  }
  return membership.currentPeriodEnd.getTime() > now.getTime();
}

export async function getReaderSiteMembership(
  db: AppDb,
  siteId: string,
  userId: string,
): Promise<ReaderMembershipState | null> {
  const rows = await db
    .select({
      status: memberships.status,
      currentPeriodEnd: memberships.currentPeriodEnd,
      cancelAtPeriodEnd: memberships.cancelAtPeriodEnd,
      stripeCustomerId: memberships.stripeCustomerId,
    })
    .from(memberships)
    .where(and(eq(memberships.siteId, siteId), eq(memberships.userId, userId)))
    .limit(1);

  const row = rows[0];
  if (!row || !isMembershipStatus(row.status)) {
    return null;
  }
  const notExpired =
    !row.currentPeriodEnd || row.currentPeriodEnd.getTime() > Date.now();
  return {
    status: row.status,
    currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    hasCustomerId: Boolean(row.stripeCustomerId),
    isEntitled:
      (row.status === "active" || row.status === "trialing") && notExpired,
  };
}

export async function getReaderStripeCustomerId(
  db: AppDb,
  siteId: string,
  userId: string,
): Promise<string | null> {
  const rows = await db
    .select({ stripeCustomerId: memberships.stripeCustomerId })
    .from(memberships)
    .where(and(eq(memberships.siteId, siteId), eq(memberships.userId, userId)))
    .limit(1);
  return rows[0]?.stripeCustomerId ?? null;
}

export async function upsertSiteMembershipPlan(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  input: UpsertMembershipPlanInput,
) {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  return db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(membershipPlans)
      .values({
        siteId: ctx.siteId,
        name: input.name,
        description: input.description?.trim() || null,
        priceCents: input.priceCents,
        currency: input.currency,
        interval: input.interval,
        stripePriceId: input.stripePriceId ?? null,
        isActive: input.isActive,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [membershipPlans.siteId],
        set: {
          name: input.name,
          description: input.description?.trim() || null,
          priceCents: input.priceCents,
          currency: input.currency,
          interval: input.interval,
          stripePriceId: input.stripePriceId ?? null,
          isActive: input.isActive,
          updatedAt: new Date(),
        },
      })
      .returning();

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "membership_plan.updated",
      targetType: "membership_plan",
      targetId: saved?.id ?? null,
      metadata: {
        priceCents: input.priceCents,
        currency: input.currency,
        interval: input.interval,
        isActive: input.isActive,
      },
    });

    if (!saved) {
      throw new HttpError(500, "Failed to save membership plan");
    }
    return saved;
  });
}

export async function getSiteMembershipsDashboard(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<MembershipDashboardData> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const [planRows, countRows, memberRows] = await Promise.all([
    db
      .select({
        id: membershipPlans.id,
        name: membershipPlans.name,
        description: membershipPlans.description,
        priceCents: membershipPlans.priceCents,
        currency: membershipPlans.currency,
        interval: membershipPlans.interval,
        stripePriceId: membershipPlans.stripePriceId,
        isActive: membershipPlans.isActive,
      })
      .from(membershipPlans)
      .where(eq(membershipPlans.siteId, ctx.siteId))
      .limit(1),
    db
      .select({
        status: memberships.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(memberships)
      .where(eq(memberships.siteId, ctx.siteId))
      .groupBy(memberships.status),
    db
      .select({
        id: memberships.id,
        userName: user.name,
        userEmail: user.email,
        status: memberships.status,
        currentPeriodEnd: memberships.currentPeriodEnd,
        cancelAtPeriodEnd: memberships.cancelAtPeriodEnd,
      })
      .from(memberships)
      .innerJoin(user, eq(memberships.userId, user.id))
      .where(eq(memberships.siteId, ctx.siteId))
      .orderBy(desc(memberships.updatedAt))
      .limit(100),
  ]);

  const counts = { active: 0, trialing: 0, pastDue: 0, canceled: 0 };
  for (const row of countRows) {
    if (row.status === "active") counts.active = Number(row.count);
    else if (row.status === "trialing") counts.trialing = Number(row.count);
    else if (row.status === "past_due") counts.pastDue = Number(row.count);
    else if (row.status === "canceled") counts.canceled = Number(row.count);
  }

  const plan = planRows[0];
  return {
    plan: plan
      ? {
          ...plan,
          interval: plan.interval === "year" ? "year" : "month",
        }
      : null,
    counts,
    members: memberRows.map((row) => ({
      ...row,
      currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    })),
  };
}

/**
 * Processes a signature-verified Stripe webhook event inside an idempotent
 * database transaction. Duplicate `stripe_event_id` deliveries are ignored.
 */
export async function processStripeWebhookEvent(
  db: AppDb,
  event: StripeWebhookEventPayload,
): Promise<{ duplicate: boolean; handled: boolean }> {
  const obj = event.data.object;
  const meta = asMetadataRecord(obj.metadata);
  const metaSiteId = safeUuid(meta?.site_id);

  return db.transaction(async (tx) => {
    const insertedEvent = await tx
      .insert(stripeWebhookEvents)
      .values({
        stripeEventId: event.id,
        eventType: event.type,
        siteId: metaSiteId,
      })
      .onConflictDoNothing({ target: [stripeWebhookEvents.stripeEventId] })
      .returning({ id: stripeWebhookEvents.id });

    if (insertedEvent.length === 0) {
      return { duplicate: true, handled: false };
    }

    if (event.type === "checkout.session.completed") {
      const siteId = safeUuid(meta?.site_id);
      const userId = safeUuid(meta?.user_id);
      const planId = safeUuid(meta?.plan_id);
      const customerId = asString(obj.customer);
      const subscriptionId = asString(obj.subscription);

      if (siteId && userId) {
        const paymentStatus = asString(obj.payment_status);
        const initialStatus: MembershipStatus =
          paymentStatus === "paid" || paymentStatus === "no_payment_required"
            ? "active"
            : "incomplete";

        await tx
          .insert(memberships)
          .values({
            siteId,
            userId,
            planId,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            status: initialStatus,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [memberships.siteId, memberships.userId],
            set: {
              planId,
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscriptionId,
              status: initialStatus,
              updatedAt: new Date(),
            },
          });
        return { duplicate: false, handled: true };
      }
      return { duplicate: false, handled: false };
    }

    if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const subscriptionId = asString(obj.id);
      const customerId = asString(obj.customer);
      const rawStatus =
        event.type === "customer.subscription.deleted"
          ? "canceled"
          : asString(obj.status);
      const status: MembershipStatus =
        rawStatus && isMembershipStatus(rawStatus) ? rawStatus : "incomplete";
      const currentPeriodEnd = unixToDate(obj.current_period_end);
      const cancelAtPeriodEnd = obj.cancel_at_period_end === true;

      const siteId = safeUuid(meta?.site_id);
      const userId = safeUuid(meta?.user_id);
      const planId = safeUuid(meta?.plan_id);

      if (subscriptionId) {
        const existingBySub = await tx
          .select({ id: memberships.id, siteId: memberships.siteId })
          .from(memberships)
          .where(eq(memberships.stripeSubscriptionId, subscriptionId))
          .limit(1);

        if (existingBySub[0]) {
          await tx
            .update(memberships)
            .set({
              status,
              stripeCustomerId: customerId ?? undefined,
              currentPeriodEnd,
              cancelAtPeriodEnd,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(memberships.id, existingBySub[0].id),
                eq(memberships.siteId, existingBySub[0].siteId),
              ),
            );
          return { duplicate: false, handled: true };
        }
      }

      if (siteId && userId) {
        await tx
          .insert(memberships)
          .values({
            siteId,
            userId,
            planId,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            status,
            currentPeriodEnd,
            cancelAtPeriodEnd,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [memberships.siteId, memberships.userId],
            set: {
              planId,
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscriptionId,
              status,
              currentPeriodEnd,
              cancelAtPeriodEnd,
              updatedAt: new Date(),
            },
          });
        return { duplicate: false, handled: true };
      }

      return { duplicate: false, handled: false };
    }

    if (event.type === "invoice.payment_failed") {
      const subscriptionId = asString(obj.subscription);
      if (subscriptionId) {
        await tx
          .update(memberships)
          .set({ status: "past_due", updatedAt: new Date() })
          .where(eq(memberships.stripeSubscriptionId, subscriptionId));
        return { duplicate: false, handled: true };
      }
      return { duplicate: false, handled: false };
    }

    return { duplicate: false, handled: false };
  });
}
