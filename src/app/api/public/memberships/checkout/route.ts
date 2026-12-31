import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isRazorpayConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  createRazorpayPlan,
  createRazorpaySubscription,
} from "@/lib/memberships/razorpay";
import {
  getSiteMembershipPlanForPublic,
  recordPendingRazorpayMembership,
  savePlanRazorpayId,
} from "@/lib/memberships/repository";
import { getCachedPublicSite } from "@/lib/public/queries";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const env = getEnv();
    if (
      !isRazorpayConfigured(env) ||
      !env.RAZORPAY_KEY_ID ||
      !env.RAZORPAY_KEY_SECRET
    ) {
      return NextResponse.json(
        { error: "Paid memberships are not configured on this server" },
        { status: 503 },
      );
    }

    const session = await getServerSession();
    if (!session?.user.id || !session.user.email) {
      return NextResponse.json(
        { error: "Sign in required to subscribe" },
        { status: 401 },
      );
    }

    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const clientKey = getRequestClientKey(request);
    const rate = authActionRateLimiter.check(
      `checkout:${siteSlug}:${clientKey}`,
      10,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many checkout requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const site = await getCachedPublicSite(siteSlug);
    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const db = getDb();
    const plan = await getSiteMembershipPlanForPublic(db, site.id);
    if (!plan) {
      return NextResponse.json(
        { error: "No active membership plan for this site" },
        { status: 404 },
      );
    }

    let razorpayPlanId = plan.razorpayPlanId;
    if (!razorpayPlanId) {
      const createdPlan = await createRazorpayPlan({
        keyId: env.RAZORPAY_KEY_ID,
        keySecret: env.RAZORPAY_KEY_SECRET,
        name: `${site.name} — ${plan.name}`,
        description: plan.description,
        priceCents: plan.priceCents,
        currency: plan.currency,
        interval: plan.interval,
      });
      razorpayPlanId = createdPlan.id;
      await savePlanRazorpayId(db, site.id, plan.id, razorpayPlanId);
    }

    const subscription = await createRazorpaySubscription({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      razorpayPlanId,
      siteId: site.id,
      userId: session.user.id,
      planDbId: plan.id,
      interval: plan.interval,
      userEmail: session.user.email,
    });

    await recordPendingRazorpayMembership(db, {
      siteId: site.id,
      userId: session.user.id,
      planId: plan.id,
      razorpaySubscriptionId: subscription.id,
    });

    return NextResponse.json({ url: subscription.shortUrl }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
