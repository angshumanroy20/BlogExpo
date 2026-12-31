import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isStripeConfigured } from "@/env";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { getReaderStripeCustomerId } from "@/lib/memberships/repository";
import { createStripePortalSession } from "@/lib/memberships/stripe";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { getCachedPublicSite } from "@/lib/public/queries";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const env = getEnv();
    if (!isStripeConfigured(env) || !env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: "Billing portal is not configured" },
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

    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const site = await getCachedPublicSite(siteSlug);
    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const customerId = await getReaderStripeCustomerId(
      getDb(),
      site.id,
      session.user.id,
    );
    if (!customerId) {
      return NextResponse.json(
        { error: "No billing account found for this site" },
        { status: 404 },
      );
    }

    const origin = buildPublicSiteOrigin(site.slug, env.ROOT_DOMAIN, env.APP_URL);
    const portal = await createStripePortalSession({
      secretKey: env.STRIPE_SECRET_KEY,
      customerId,
      returnUrl: `${origin}/membership`,
    });

    return NextResponse.json({ url: portal.url }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
