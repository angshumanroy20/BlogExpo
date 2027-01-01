import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { getServerSession } from "@/lib/auth";
import { submitPublicComment } from "@/lib/comments/repository";
import { submitCommentSchema } from "@/lib/comments/validation";
import { resolveVerifiedSiteSlugByHostname } from "@/lib/domains/repository";
import { handleApiError } from "@/lib/http";
import { extractSiteSlugFromHost } from "@/lib/public/hosts";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

async function resolvePublicSiteSlugFromRequest(
  request: Request,
): Promise<string | null> {
  const host = request.headers.get("host");
  if (!host) {
    return null;
  }
  const rootDomain = getEnv().ROOT_DOMAIN;
  const subSlug = extractSiteSlugFromHost(host, rootDomain);
  if (subSlug) {
    return subSlug;
  }
  const hostname = host.split(":")[0] ?? "";
  return resolveVerifiedSiteSlugByHostname(getDb(), hostname);
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const clientKey = getRequestClientKey(request);
    const siteRate = authActionRateLimiter.check(
      `comments:site:${siteSlug}:${clientKey}`,
      5,
      60_000,
    );
    if (!siteRate.allowed) {
      return NextResponse.json(
        { error: "Too many comments submitted. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(siteRate.retryAfterSeconds) },
        },
      );
    }

    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > 16_384) {
      return NextResponse.json(
        { error: "Comment payload is too large." },
        { status: 413 },
      );
    }
    let rawBody: unknown = null;
    try {
      rawBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      rawBody = null;
    }
    const input = submitCommentSchema.parse(rawBody);

    const postRate = authActionRateLimiter.check(
      `comments:post:${siteSlug}:${input.postSlug}:${clientKey}`,
      2,
      60_000,
    );
    if (!postRate.allowed) {
      return NextResponse.json(
        { error: "Slow down — please wait before commenting again." },
        {
          status: 429,
          headers: { "Retry-After": String(postRate.retryAfterSeconds) },
        },
      );
    }

    const session = await getServerSession();
    const result = await submitPublicComment(getDb(), {
      siteSlug,
      input,
      authenticatedUserId: session?.user.id ?? null,
    });

    if (result.status === "approved") {
      revalidateSitePublicCache(result.siteId, {
        postSlugs: [result.postSlug],
      });
    }

    // Do not reveal spam detection details to automated submitters.
    const message =
      result.status === "approved"
        ? "Comment posted."
        : "Thanks! Your comment has been submitted for moderation.";

    return NextResponse.json(
      {
        id: result.id,
        status: result.status === "spam" ? "pending" : result.status,
        message,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
