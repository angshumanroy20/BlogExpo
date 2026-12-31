import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isStripeConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  getReaderStripeCustomerId,
  getSiteMembershipPlanForPublic,
} from "@/lib/memberships/repository";
import { createStripeCheckoutSession } from "@/lib/memberships/stripe";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { getCachedPublicSite } from "@/lib/public/queries";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const env = getEnv();
    if (!isStripeConfigured(env) || !env.STRIPE_SECRET_KEY) {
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

    const existingCustomerId = await getReaderStripeCustomerId(
      db,
      site.id,
      session.user.id,
    );
    const origin = buildPublicSiteOrigin(site.slug, env.ROOT_DOMAIN, env.APP_URL);

    const checkout = await createStripeCheckoutSession({
      secretKey: env.STRIPE_SECRET_KEY,
      siteId: site.id,
      userId: session.user.id,
      userEmail: session.user.email,
      planId: plan.id,
      planName: `${site.name} — ${plan.name}`,
      priceCents: plan.priceCents,
      currency: plan.currency,
      interval: plan.interval,
      stripePriceId: plan.stripePriceId,
      customerId: existingCustomerId,
      successUrl: `${origin}/membership?status=success`,
      cancelUrl: `${origin}/membership?status=canceled`,
    });

    return NextResponse.json({ url: checkout.url }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
