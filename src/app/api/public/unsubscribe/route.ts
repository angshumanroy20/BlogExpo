import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { unsubscribeFromSiteNewsletter } from "@/lib/newsletter/repository";
import { opaqueTokenSchema } from "@/lib/newsletter/validation";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";

function parseToken(request: Request): string | null {
  const url = new URL(request.url);
  const parsed = opaqueTokenSchema.safeParse(url.searchParams.get("token") ?? "");
  return parsed.success ? parsed.data : null;
}

export async function GET(request: Request): Promise<NextResponse> {
  const siteSlug = await resolvePublicSiteSlugFromRequest(request);
  if (!siteSlug) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }

  const env = getEnv();
  const origin = buildPublicSiteOrigin(siteSlug, env.ROOT_DOMAIN, env.APP_URL);
  const token = parseToken(request);
  if (!token) {
    return NextResponse.redirect(`${origin}/subscribe?status=invalid`);
  }

  const ok = await unsubscribeFromSiteNewsletter(getDb(), { siteSlug, token });
  return NextResponse.redirect(
    `${origin}/subscribe?status=${ok ? "unsubscribed" : "invalid"}`,
  );
}

/**
 * RFC 8058 one-click unsubscribe endpoint invoked by email clients sending
 * `POST` with `List-Unsubscribe=One-Click`.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const siteSlug = await resolvePublicSiteSlugFromRequest(request);
  if (!siteSlug) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }

  const token = parseToken(request);
  if (!token) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  const ok = await unsubscribeFromSiteNewsletter(getDb(), { siteSlug, token });
  if (!ok) {
    return NextResponse.json({ error: "Subscription not found" }, { status: 404 });
  }
  return NextResponse.json({ unsubscribed: true }, { status: 200 });
}
