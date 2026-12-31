import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  auditLogs,
  newsletterCampaigns,
  newsletterDeliveries,
  posts,
  sites,
  subscribers,
} from "@/db/schema";
import { getEnv } from "@/env";
import { requirePermission } from "@/lib/authz";
import { sendTransactionalEmail } from "@/lib/email";
import { HttpError } from "@/lib/http";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  deriveNewsletterUnsubscribeToken,
  escapeEmailHtml,
  generateOpaqueToken,
  hashOpaqueToken,
} from "./tokens";
import type { SubscribeInput } from "./validation";

export interface NewsletterCampaignSummary {
  id: string;
  postId: string;
  postTitle: string;
  postSlug: string;
  subject: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  sentAt: string | null;
  createdAt: string;
}

export interface NewsletterOverview {
  counts: {
    active: number;
    pending: number;
    unsubscribed: number;
    bounced: number;
  };
  subscribers: Array<{
    id: string;
    email: string;
    name: string | null;
    status: string;
    confirmedAt: string | null;
    createdAt: string;
  }>;
  campaigns: NewsletterCampaignSummary[];
  publishedPosts: Array<{
    id: string;
    title: string;
    slug: string;
    publishedAt: string | null;
    hasCampaign: boolean;
  }>;
}

function getSiteOrigin(siteSlug: string): string {
  const env = getEnv();
  return buildPublicSiteOrigin(siteSlug, env.ROOT_DOMAIN, env.APP_URL).replace(
    /\/+$/,
    "",
  );
}

/**
 * Initiates double opt-in subscription scoped to `siteSlug`.
 * Returns a generic message regardless of prior subscription state to prevent
 * subscriber email enumeration.
 */
export async function requestSiteSubscription(
  db: AppDb,
  params: {
    siteSlug: string;
    input: SubscribeInput;
  },
): Promise<{ status: "pending_confirmation" }> {
  // Honeypot silently succeeds without writing or emailing.
  if (params.input.website && params.input.website.trim().length > 0) {
    return { status: "pending_confirmation" };
  }

  const siteRows = await db
    .select({ id: sites.id, name: sites.name, slug: sites.slug })
    .from(sites)
    .where(
      and(
        eq(sites.slug, params.siteSlug.trim().toLowerCase()),
        isNull(sites.deletedAt),
      ),
    )
    .limit(1);

  const site = siteRows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  const secret = getEnv().BETTER_AUTH_SECRET;
  const email = params.input.email.trim().toLowerCase();
  const cleanName = params.input.name?.trim() || null;

  const existingRows = await db
    .select({
      id: subscribers.id,
      status: subscribers.status,
    })
    .from(subscribers)
    .where(and(eq(subscribers.siteId, site.id), eq(subscribers.email, email)))
    .limit(1);

  const existing = existingRows[0];
  if (existing?.status === "active") {
    // Do not reveal active status or resend confirmation.
    return { status: "pending_confirmation" };
  }

  const rawVerifyToken = generateOpaqueToken();
  const verifyTokenHash = hashOpaqueToken(rawVerifyToken);
  let subscriberId = existing?.id;

  if (existing) {
    const rawUnsubToken = deriveNewsletterUnsubscribeToken(
      site.id,
      existing.id,
      secret,
    );
    await db
      .update(subscribers)
      .set({
        name: cleanName,
        status: "pending",
        verificationTokenHash: verifyTokenHash,
        unsubscribeTokenHash: hashOpaqueToken(rawUnsubToken),
        unsubscribedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(subscribers.id, existing.id), eq(subscribers.siteId, site.id)),
      );
  } else {
    subscriberId = randomUUID();
    const rawUnsubToken = deriveNewsletterUnsubscribeToken(
      site.id,
      subscriberId,
      secret,
    );
    await db.insert(subscribers).values({
      id: subscriberId,
      siteId: site.id,
      email,
      name: cleanName,
      status: "pending",
      verificationTokenHash: verifyTokenHash,
      unsubscribeTokenHash: hashOpaqueToken(rawUnsubToken),
    });
  }

  const origin = getSiteOrigin(site.slug);
  const confirmUrl = `${origin}/api/public/subscribe/confirm?token=${encodeURIComponent(rawVerifyToken)}`;
  const safeSiteName = escapeEmailHtml(site.name);
  const safeConfirmUrl = escapeEmailHtml(confirmUrl);

  await sendTransactionalEmail({
    to: email,
    subject: `Confirm your subscription to ${site.name}`,
    text: [
      `Hi${cleanName ? ` ${cleanName}` : ""},`,
      "",
      `Please confirm your email subscription to ${site.name} by opening this link:`,
      confirmUrl,
      "",
      "If you did not request this, you can safely ignore this email.",
    ].join("\n"),
    html: `<p>Hi${cleanName ? ` ${escapeEmailHtml(cleanName)}` : ""},</p>
<p>Please confirm your email subscription to <strong>${safeSiteName}</strong>:</p>
<p><a href="${safeConfirmUrl}">Confirm subscription</a></p>
<p>If you did not request this, you can safely ignore this email.</p>`,
  });

  return { status: "pending_confirmation" };
}

export async function confirmSiteSubscription(
  db: AppDb,
  params: { siteSlug: string; token: string },
): Promise<boolean> {
  const siteRows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(
      and(
        eq(sites.slug, params.siteSlug.trim().toLowerCase()),
        isNull(sites.deletedAt),
      ),
    )
    .limit(1);

  const site = siteRows[0];
  if (!site) {
    return false;
  }

  const tokenHash = hashOpaqueToken(params.token);
  const updated = await db
    .update(subscribers)
    .set({
      status: "active",
      verificationTokenHash: null,
      confirmedAt: new Date(),
      unsubscribedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(subscribers.siteId, site.id),
        eq(subscribers.verificationTokenHash, tokenHash),
        eq(subscribers.status, "pending"),
      ),
    )
    .returning({ id: subscribers.id });

  return updated.length > 0;
}

export async function unsubscribeFromSiteNewsletter(
  db: AppDb,
  params: { siteSlug: string; token: string },
): Promise<boolean> {
  const siteRows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(
      and(
        eq(sites.slug, params.siteSlug.trim().toLowerCase()),
        isNull(sites.deletedAt),
      ),
    )
    .limit(1);

  const site = siteRows[0];
  if (!site) {
    return false;
  }

  const tokenHash = hashOpaqueToken(params.token);
  const updated = await db
    .update(subscribers)
    .set({
      status: "unsubscribed",
      verificationTokenHash: null,
      unsubscribedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(subscribers.siteId, site.id),
        eq(subscribers.unsubscribeTokenHash, tokenHash),
      ),
    )
    .returning({ id: subscribers.id });

  return updated.length > 0;
}

/**
 * Atomically queues a newsletter campaign for a published post.
 * Unique constraint on `(site_id, post_id)` prevents queueing or sending twice.
 */
export async function queuePostNewsletterCampaign(
  db: AppDb,
  params: {
    siteId: string;
    userId: string | null | undefined;
    postId: string;
    subject?: string;
  },
): Promise<{
  campaignId: string;
  totalRecipients: number;
  status: string;
}> {
  const ctx = await requireSiteContext(db, params.siteId, params.userId);
  requirePermission(ctx, "post:publish");

  const postRows = await db
    .select({
      id: posts.id,
      title: posts.title,
      slug: posts.slug,
      status: posts.status,
    })
    .from(posts)
    .where(
      and(
        eq(posts.id, params.postId),
        eq(posts.siteId, ctx.siteId),
        isNull(posts.deletedAt),
      ),
    )
    .limit(1);

  const post = postRows[0];
  if (!post) {
    throw new HttpError(404, "Post not found");
  }
  if (post.status !== "published") {
    throw new HttpError(400, "Only published posts can be sent as newsletters");
  }

  const subject = (params.subject?.trim() || post.title).slice(0, 160);

  return db.transaction(async (tx) => {
    const insertedCampaigns = await tx
      .insert(newsletterCampaigns)
      .values({
        siteId: ctx.siteId,
        postId: post.id,
        createdByUserId: ctx.userId,
        subject,
        status: "queued",
      })
      .onConflictDoNothing({
        target: [newsletterCampaigns.siteId, newsletterCampaigns.postId],
      })
      .returning({ id: newsletterCampaigns.id });

    const campaign = insertedCampaigns[0];
    if (!campaign) {
      throw new HttpError(
        409,
        "A newsletter has already been queued or sent for this post",
      );
    }

    const activeSubs = await tx
      .select({ id: subscribers.id })
      .from(subscribers)
      .where(
        and(
          eq(subscribers.siteId, ctx.siteId),
          eq(subscribers.status, "active"),
        ),
      );

    if (activeSubs.length > 0) {
      await tx
        .insert(newsletterDeliveries)
        .values(
          activeSubs.map((sub) => ({
            siteId: ctx.siteId,
            campaignId: campaign.id,
            subscriberId: sub.id,
            status: "pending",
          })),
        )
        .onConflictDoNothing({
          target: [
            newsletterDeliveries.campaignId,
            newsletterDeliveries.subscriberId,
          ],
        });
    }

    const finalStatus = activeSubs.length === 0 ? "sent" : "queued";
    await tx
      .update(newsletterCampaigns)
      .set({
        totalRecipients: activeSubs.length,
        status: finalStatus,
        sentAt: activeSubs.length === 0 ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(newsletterCampaigns.id, campaign.id),
          eq(newsletterCampaigns.siteId, ctx.siteId),
        ),
      );

    await tx.insert(auditLogs).values({
      siteId: ctx.siteId,
      actorUserId: ctx.userId,
      action: "newsletter.queued",
      targetType: "newsletter_campaign",
      targetId: campaign.id,
      metadata: {
        postId: post.id,
        recipients: activeSubs.length,
      },
    });

    return {
      campaignId: campaign.id,
      totalRecipients: activeSubs.length,
      status: finalStatus,
    };
  });
}

/**
 * Claims pending deliveries using `FOR UPDATE SKIP LOCKED` and transitions each
 * row `pending -> sending -> sent|failed` so concurrent workers can NEVER send
 * the same post twice to any subscriber.
 */
export async function processPendingNewsletterDeliveries(
  db: AppDb,
  options: { maxBatch?: number; campaignId?: string } = {},
): Promise<{
  claimed: number;
  sent: number;
  failed: number;
}> {
  const maxBatch = Math.min(Math.max(1, Math.trunc(options.maxBatch ?? 25)), 100);
  const secret = getEnv().BETTER_AUTH_SECRET;

  const claimedRows = await db.transaction(async (tx) => {
    const conditions = [eq(newsletterDeliveries.status, "pending")];
    if (options.campaignId) {
      conditions.push(eq(newsletterDeliveries.campaignId, options.campaignId));
    }

    const locked = await tx
      .select({ id: newsletterDeliveries.id, campaignId: newsletterDeliveries.campaignId })
      .from(newsletterDeliveries)
      .where(and(...conditions))
      .orderBy(newsletterDeliveries.createdAt)
      .limit(maxBatch)
      .for("update", { skipLocked: true });

    if (locked.length === 0) {
      return [];
    }

    const ids = locked.map((row) => row.id);
    const campaignIds = [...new Set(locked.map((row) => row.campaignId))];

    await tx
      .update(newsletterDeliveries)
      .set({
        status: "sending",
        attemptCount: sql`${newsletterDeliveries.attemptCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          inArray(newsletterDeliveries.id, ids),
          eq(newsletterDeliveries.status, "pending"),
        ),
      );

    await tx
      .update(newsletterCampaigns)
      .set({
        status: "processing",
        lockedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(inArray(newsletterCampaigns.id, campaignIds));

    return tx
      .select({
        deliveryId: newsletterDeliveries.id,
        siteId: newsletterDeliveries.siteId,
        campaignId: newsletterDeliveries.campaignId,
        subscriberId: subscribers.id,
        subscriberEmail: subscribers.email,
        subscriberStatus: subscribers.status,
        siteName: sites.name,
        siteSlug: sites.slug,
        postTitle: posts.title,
        postSlug: posts.slug,
        postExcerpt: posts.excerpt,
        postIsPaid: posts.isPaid,
        subject: newsletterCampaigns.subject,
      })
      .from(newsletterDeliveries)
      .innerJoin(
        newsletterCampaigns,
        and(
          eq(newsletterDeliveries.campaignId, newsletterCampaigns.id),
          eq(newsletterDeliveries.siteId, newsletterCampaigns.siteId),
        ),
      )
      .innerJoin(
        subscribers,
        and(
          eq(newsletterDeliveries.subscriberId, subscribers.id),
          eq(newsletterDeliveries.siteId, subscribers.siteId),
        ),
      )
      .innerJoin(sites, eq(newsletterDeliveries.siteId, sites.id))
      .innerJoin(
        posts,
        and(
          eq(newsletterCampaigns.postId, posts.id),
          eq(newsletterCampaigns.siteId, posts.siteId),
        ),
      )
      .where(inArray(newsletterDeliveries.id, ids));
  });

  let sent = 0;
  let failed = 0;
  const touchedCampaigns = new Set<string>();

  for (const row of claimedRows) {
    touchedCampaigns.add(row.campaignId);
    if (row.subscriberStatus !== "active") {
      // Skip unsubscribed/bounced recipients without sending.
      await db
        .update(newsletterDeliveries)
        .set({
          status: "failed",
          lastError: "Subscriber no longer active",
          updatedAt: new Date(),
        })
        .where(eq(newsletterDeliveries.id, row.deliveryId));
      failed += 1;
      continue;
    }

    const origin = getSiteOrigin(row.siteSlug);
    const postUrl = `${origin}/${encodeURIComponent(row.postSlug)}`;
    const unsubToken = deriveNewsletterUnsubscribeToken(
      row.siteId,
      row.subscriberId,
      secret,
    );
    const unsubUrl = `${origin}/api/public/unsubscribe?token=${encodeURIComponent(unsubToken)}`;
    const summaryText = row.postIsPaid
      ? `${row.postExcerpt ?? "A new members-only issue has been published."} Sign in as a paid member to read the full article.`
      : (row.postExcerpt ?? `Read "${row.postTitle}" on ${row.siteName}.`);

    try {
      await sendTransactionalEmail({
        to: row.subscriberEmail,
        subject: row.subject,
        headers: {
          "List-Unsubscribe": `<${unsubUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        text: [
          row.postTitle,
          "",
          summaryText,
          "",
          `Read online: ${postUrl}`,
          "",
          `Unsubscribe: ${unsubUrl}`,
        ].join("\n"),
        html: `<h2>${escapeEmailHtml(row.postTitle)}</h2>
<p>${escapeEmailHtml(summaryText)}</p>
<p><a href="${escapeEmailHtml(postUrl)}">Read on ${escapeEmailHtml(row.siteName)}</a></p>
<hr />
<p style="font-size:12px;color:#666;">You are receiving this because you subscribed to ${escapeEmailHtml(row.siteName)}. <a href="${escapeEmailHtml(unsubUrl)}">One-click unsubscribe</a></p>`,
      });

      await db
        .update(newsletterDeliveries)
        .set({
          status: "sent",
          sentAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(newsletterDeliveries.id, row.deliveryId));
      sent += 1;
    } catch (error) {
      const message =
        error instanceof Error ? error.message.slice(0, 240) : "Send failed";
      await db
        .update(newsletterDeliveries)
        .set({
          status: "failed",
          lastError: message,
          updatedAt: new Date(),
        })
        .where(eq(newsletterDeliveries.id, row.deliveryId));
      failed += 1;
    }
  }

  // Recompute aggregate counters and finalize finished campaigns.
  for (const campaignId of touchedCampaigns) {
    const statRows = await db
      .select({
        status: newsletterDeliveries.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(newsletterDeliveries)
      .where(eq(newsletterDeliveries.campaignId, campaignId))
      .groupBy(newsletterDeliveries.status);

    let pendingCount = 0;
    let sendingCount = 0;
    let sentCount = 0;
    let failedCount = 0;
    for (const row of statRows) {
      if (row.status === "pending") pendingCount = Number(row.count);
      else if (row.status === "sending") sendingCount = Number(row.count);
      else if (row.status === "sent") sentCount = Number(row.count);
      else if (row.status === "failed") failedCount = Number(row.count);
    }

    const done = pendingCount === 0 && sendingCount === 0;
    await db
      .update(newsletterCampaigns)
      .set({
        sentCount,
        failedCount,
        status: done ? (failedCount > 0 && sentCount === 0 ? "failed" : "sent") : "processing",
        sentAt: done ? new Date() : null,
        lockedAt: done ? null : new Date(),
        updatedAt: new Date(),
      })
      .where(eq(newsletterCampaigns.id, campaignId));
  }

  return { claimed: claimedRows.length, sent, failed };
}

export async function getSiteNewsletterOverview(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<NewsletterOverview> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "post:publish");

  const [countRows, subRows, campaignRows, publishedRows] = await Promise.all([
    db
      .select({
        status: subscribers.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(subscribers)
      .where(eq(subscribers.siteId, ctx.siteId))
      .groupBy(subscribers.status),
    db
      .select({
        id: subscribers.id,
        email: subscribers.email,
        name: subscribers.name,
        status: subscribers.status,
        confirmedAt: subscribers.confirmedAt,
        createdAt: subscribers.createdAt,
      })
      .from(subscribers)
      .where(eq(subscribers.siteId, ctx.siteId))
      .orderBy(desc(subscribers.createdAt))
      .limit(100),
    db
      .select({
        id: newsletterCampaigns.id,
        postId: newsletterCampaigns.postId,
        postTitle: posts.title,
        postSlug: posts.slug,
        subject: newsletterCampaigns.subject,
        status: newsletterCampaigns.status,
        totalRecipients: newsletterCampaigns.totalRecipients,
        sentCount: newsletterCampaigns.sentCount,
        failedCount: newsletterCampaigns.failedCount,
        sentAt: newsletterCampaigns.sentAt,
        createdAt: newsletterCampaigns.createdAt,
      })
      .from(newsletterCampaigns)
      .innerJoin(
        posts,
        and(
          eq(newsletterCampaigns.postId, posts.id),
          eq(newsletterCampaigns.siteId, posts.siteId),
        ),
      )
      .where(eq(newsletterCampaigns.siteId, ctx.siteId))
      .orderBy(desc(newsletterCampaigns.createdAt))
      .limit(50),
    db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        publishedAt: posts.publishedAt,
      })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, ctx.siteId),
          eq(posts.status, "published"),
          isNull(posts.deletedAt),
        ),
      )
      .orderBy(desc(posts.publishedAt))
      .limit(50),
  ]);

  const counts = { active: 0, pending: 0, unsubscribed: 0, bounced: 0 };
  for (const row of countRows) {
    if (row.status === "active") counts.active = Number(row.count);
    else if (row.status === "pending") counts.pending = Number(row.count);
    else if (row.status === "unsubscribed") counts.unsubscribed = Number(row.count);
    else if (row.status === "bounced") counts.bounced = Number(row.count);
  }

  const campaignPostIds = new Set(campaignRows.map((c) => c.postId));

  return {
    counts,
    subscribers: subRows.map((row) => ({
      ...row,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
    campaigns: campaignRows.map((row) => ({
      ...row,
      sentAt: row.sentAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
    publishedPosts: publishedRows.map((row) => ({
      ...row,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      hasCampaign: campaignPostIds.has(row.id),
    })),
  };
}
