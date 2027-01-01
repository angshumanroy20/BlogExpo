import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isRazorpayConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { cancelRazorpaySubscription } from "@/lib/memberships/razorpay";
import {
  getReaderRazorpaySubscriptionId,
  markMembershipCancelAtPeriodEnd,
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
        { error: "Billing cancellation is not configured" },
        { status: 503 },
      );
    }

    const session = await getServerSession();
    if (!session?.user.id) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const rate = authActionRateLimiter.check(
      `membership:cancel:${getRequestClientKey(request, session.user.id)}`,
      10,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const site = await getCachedPublicSite(siteSlug);
    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const db = getDb();
    const subscriptionId = await getReaderRazorpaySubscriptionId(
      db,
      site.id,
      session.user.id,
    );
    if (!subscriptionId) {
      return NextResponse.json(
        { error: "No active Razorpay subscription found for this site" },
        { status: 404 },
      );
    }

    await cancelRazorpaySubscription({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      subscriptionId,
      cancelAtCycleEnd: true,
    });
    await markMembershipCancelAtPeriodEnd(db, site.id, session.user.id);

    return NextResponse.json({ cancelAtPeriodEnd: true }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
