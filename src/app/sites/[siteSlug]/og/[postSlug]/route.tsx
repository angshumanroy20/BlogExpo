import { ImageResponse } from "next/og";
import { getCachedPublicPost, getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteSlug: string; postSlug: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<Response> {
  const { siteSlug, postSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return new Response("Not found", { status: 404 });
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return new Response("Not found", { status: 404 });
  }
  const post = await getCachedPublicPost(site.id, postSlug);
  if (!post) {
    return new Response("Not found", { status: 404 });
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          color: "#fafafa",
          padding: "64px",
          borderTop: `14px solid ${site.accentColor}`,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 30, color: "#d4d4d8", display: "flex" }}>
          {site.name}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.15 }}>
            {post.title.slice(0, 110)}
          </div>
          {post.excerpt ? (
            <div style={{ fontSize: 28, color: "#a1a1aa", maxWidth: "1000px" }}>
              {post.excerpt.slice(0, 140)}
            </div>
          ) : null}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 24,
            color: "#a1a1aa",
          }}
        >
          <span>{post.authorName}</span>
          <span>{post.readingTimeMinutes} min read</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control":
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    },
  );
}
