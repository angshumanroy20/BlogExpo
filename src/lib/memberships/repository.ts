import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  auditLogs,
  membershipPlans,
  memberships,
  paymentWebhookEvents,
  siteMembers,
  user,
} from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  isMembershipStatus,
  type MembershipStatus,
  type RazorpayWebhookEventPayload,
  type UpsertMembershipPlanInput,
} from "./validation";

export interface PublicMembershipPlan {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  interval: "month" | "year";
  razorpayPlanId: string | null;
}

export interface ReaderMembershipState {
  status: MembershipStatus;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasSubscriptionId: boolean;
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
    razorpayPlanId: string | null;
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

function asNotesRecord(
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
      razorpayPlanId: membershipPlans.razorpayPlanId,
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

export async function savePlanRazorpayId(
  db: AppDb,
  siteId: string,
  planDbId: string,
  razorpayPlanId: string,
): Promise<void> {
  await db
    .update(membershipPlans)
    .set({ razorpayPlanId, updatedAt: new Date() })
    .where(
      and(
        eq(membershipPlans.id, planDbId),
        eq(membershipPlans.siteId, siteId),
      ),
    );
}

export async function recordPendingRazorpayMembership(
  db: AppDb,
  params: {
    siteId: string;
    userId: string;
    planId: string;
    razorpaySubscriptionId: string;
  },
): Promise<void> {
  await db
    .insert(memberships)
    .values({
      siteId: params.siteId,
      userId: params.userId,
      planId: params.planId,
      razorpaySubscriptionId: params.razorpaySubscriptionId,
      status: "incomplete",
      cancelAtPeriodEnd: false,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [memberships.siteId, memberships.userId],
      set: {
        planId: params.planId,
        razorpaySubscriptionId: params.razorpaySubscriptionId,
        cancelAtPeriodEnd: false,
        updatedAt: new Date(),
      },
    });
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
      razorpaySubscriptionId: memberships.razorpaySubscriptionId,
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
    hasSubscriptionId: Boolean(row.razorpaySubscriptionId),
    isEntitled:
      (row.status === "active" || row.status === "trialing") && notExpired,
  };
}

export async function getReaderRazorpaySubscriptionId(
  db: AppDb,
  siteId: string,
  userId: string,
): Promise<string | null> {
  const rows = await db
    .select({ razorpaySubscriptionId: memberships.razorpaySubscriptionId })
    .from(memberships)
    .where(and(eq(memberships.siteId, siteId), eq(memberships.userId, userId)))
    .limit(1);
  return rows[0]?.razorpaySubscriptionId ?? null;
}

export async function markMembershipCancelAtPeriodEnd(
  db: AppDb,
  siteId: string,
  userId: string,
): Promise<void> {
  await db
    .update(memberships)
    .set({ cancelAtPeriodEnd: true, updatedAt: new Date() })
    .where(and(eq(memberships.siteId, siteId), eq(memberships.userId, userId)));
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
    const existingRows = await tx
      .select({
        priceCents: membershipPlans.priceCents,
        currency: membershipPlans.currency,
        interval: membershipPlans.interval,
        razorpayPlanId: membershipPlans.razorpayPlanId,
      })
      .from(membershipPlans)
      .where(eq(membershipPlans.siteId, ctx.siteId))
      .limit(1);

    const existing = existingRows[0];
    const pricingChanged =
      existing &&
      (existing.priceCents !== input.priceCents ||
        existing.currency !== input.currency ||
        existing.interval !== input.interval);

    // Clear stale cached Razorpay plan ID if price/currency/interval changed.
    const nextRazorpayPlanId =
      input.razorpayPlanId !== undefined
        ? input.razorpayPlanId
        : pricingChanged
          ? null
          : (existing?.razorpayPlanId ?? null);

    const [saved] = await tx
      .insert(membershipPlans)
      .values({
        siteId: ctx.siteId,
        name: input.name,
        description: input.description?.trim() || null,
        priceCents: input.priceCents,
        currency: input.currency,
        interval: input.interval,
        razorpayPlanId: nextRazorpayPlanId,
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
          razorpayPlanId: nextRazorpayPlanId,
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
        provider: "razorpay",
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
        razorpayPlanId: membershipPlans.razorpayPlanId,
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

function mapRazorpayEventToStatus(eventName: string): MembershipStatus | null {
  switch (eventName) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed":
      return "active";
    case "subscription.pending":
    case "subscription.halted":
      return "past_due";
    case "subscription.cancelled":
    case "subscription.completed":
      return "canceled";
    case "subscription.authenticated":
    case "subscription.paused":
      return "incomplete";
    default:
      return null;
  }
}

/**
 * Processes a signature-verified Razorpay webhook event inside an idempotent
 * database transaction keyed by `(provider = 'razorpay', event_id)`.
 */
export async function processRazorpayWebhookEvent(
  db: AppDb,
  eventId: string,
  event: RazorpayWebhookEventPayload,
): Promise<{ duplicate: boolean; handled: boolean }> {
  const subEntity = event.payload.subscription?.entity;
  const notes = asNotesRecord(subEntity?.notes);
  const metaSiteId = safeUuid(notes?.site_id);

  return db.transaction(async (tx) => {
    const insertedEvent = await tx
      .insert(paymentWebhookEvents)
      .values({
        provider: "razorpay",
        eventId,
        eventType: event.event,
        siteId: metaSiteId,
      })
      .onConflictDoNothing({
        target: [paymentWebhookEvents.provider, paymentWebhookEvents.eventId],
      })
      .returning({ id: paymentWebhookEvents.id });

    if (insertedEvent.length === 0) {
      return { duplicate: true, handled: false };
    }

    const mappedStatus = mapRazorpayEventToStatus(event.event);
    if (!mappedStatus || !subEntity) {
      return { duplicate: false, handled: false };
    }

    const subscriptionId = asString(subEntity.id);
    const customerId = asString(subEntity.customer_id);
    const currentPeriodEnd = unixToDate(subEntity.current_end);
    const siteId = safeUuid(notes?.site_id);
    const userId = safeUuid(notes?.user_id);
    const planId = safeUuid(notes?.plan_id);

    if (subscriptionId) {
      const existingBySub = await tx
        .select({
          id: memberships.id,
          siteId: memberships.siteId,
          status: memberships.status,
        })
        .from(memberships)
        .where(eq(memberships.razorpaySubscriptionId, subscriptionId))
        .limit(1);

      if (existingBySub[0]) {
        // Avoid downgrading an already-active member on out-of-order authenticated event.
        const nextStatus =
          event.event === "subscription.authenticated" &&
          existingBySub[0].status === "active"
            ? "active"
            : mappedStatus;
        await tx
          .update(memberships)
          .set({
            status: nextStatus,
            razorpayCustomerId: customerId ?? undefined,
            ...(currentPeriodEnd ? { currentPeriodEnd } : {}),
            ...(event.event === "subscription.cancelled"
              ? { cancelAtPeriodEnd: false }
              : {}),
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
          razorpayCustomerId: customerId,
          razorpaySubscriptionId: subscriptionId,
          status: mappedStatus,
          currentPeriodEnd,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [memberships.siteId, memberships.userId],
          set: {
            planId,
            razorpayCustomerId: customerId,
            razorpaySubscriptionId: subscriptionId,
            status: mappedStatus,
            ...(currentPeriodEnd ? { currentPeriodEnd } : {}),
            updatedAt: new Date(),
          },
        });
      return { duplicate: false, handled: true };
    }

    return { duplicate: false, handled: false };
  });
}
