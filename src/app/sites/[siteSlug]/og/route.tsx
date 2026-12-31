import { ImageResponse } from "next/og";
import { getCachedPublicSite } from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteSlug: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<Response> {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return new Response("Not found", { status: 404 });
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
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
        <div style={{ fontSize: 28, color: "#a1a1aa", display: "flex" }}>
          BlogExpo Publication
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.1 }}>
            {site.name}
          </div>
          {site.tagline ? (
            <div style={{ fontSize: 32, color: "#d4d4d8", maxWidth: "960px" }}>
              {site.tagline}
            </div>
          ) : null}
        </div>
        <div style={{ fontSize: 24, color: "#a1a1aa", display: "flex" }}>
          {site.slug}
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
