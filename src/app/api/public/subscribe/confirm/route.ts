import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { confirmSiteSubscription } from "@/lib/newsletter/repository";
import { opaqueTokenSchema } from "@/lib/newsletter/validation";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";

export async function GET(request: Request): Promise<NextResponse> {
  const siteSlug = await resolvePublicSiteSlugFromRequest(request);
  if (!siteSlug) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }

  const env = getEnv();
  const origin = buildPublicSiteOrigin(siteSlug, env.ROOT_DOMAIN, env.APP_URL);
  const url = new URL(request.url);
  const parsedToken = opaqueTokenSchema.safeParse(url.searchParams.get("token") ?? "");

  if (!parsedToken.success) {
    return NextResponse.redirect(`${origin}/subscribe?status=invalid`);
  }

  const confirmed = await confirmSiteSubscription(getDb(), {
    siteSlug,
    token: parsedToken.data,
  });

  return NextResponse.redirect(
    `${origin}/subscribe?status=${confirmed ? "confirmed" : "invalid"}`,
  );
}
