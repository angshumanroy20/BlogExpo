export interface RssPostItem {
  title: string;
  url: string;
  guid: string;
  description: string;
  authorName: string;
  publishedAt: Date;
  categories: string[];
}

export interface SiteJsonLdInput {
  name: string;
  description: string;
  url: string;
}

export interface ArticleJsonLdInput {
  title: string;
  description: string;
  url: string;
  imageUrl?: string | null;
  authorName: string;
  publisherName: string;
  publishedAt: Date;
  modifiedAt?: Date | null;
  tags?: string[];
}

/**
 * Escapes text for safe inclusion inside XML elements/attributes and strips
 * control characters that invalidate XML 1.0 documents.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Safely serializes JSON-LD so `</script>` sequences can never break out of a
 * `<script type="application/ld+json">` tag.
 */
export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Uses an explicit canonical URL only when it is a valid http(s) URL;
 * otherwise falls back to the computed public URL.
 */
export function resolveCanonicalUrl(
  explicitCanonical: string | null | undefined,
  fallbackUrl: string,
): string {
  if (!explicitCanonical) {
    return fallbackUrl;
  }
  const trimmed = explicitCanonical.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Fall back to canonical site URL when invalid.
  }
  return fallbackUrl;
}

export function buildWebsiteJsonLd(
  input: SiteJsonLdInput,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: input.name,
    description: input.description,
    url: input.url,
  };
}

export function buildArticleJsonLd(
  input: ArticleJsonLdInput,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: input.title,
    description: input.description,
    url: input.url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": input.url,
    },
    datePublished: input.publishedAt.toISOString(),
    dateModified: (input.modifiedAt ?? input.publishedAt).toISOString(),
    author: {
      "@type": "Person",
      name: input.authorName,
    },
    publisher: {
      "@type": "Organization",
      name: input.publisherName,
    },
  };
  if (input.imageUrl) {
    payload.image = [input.imageUrl];
  }
  if (input.tags && input.tags.length > 0) {
    payload.keywords = input.tags.join(", ");
  }
  return payload;
}

export function buildRobotsTxt(siteOrigin: string): string {
  const normalized = siteOrigin.replace(/\/+$/, "");
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /dashboard/",
    "Disallow: /settings/",
    "Disallow: /invitations/",
    "Disallow: /sign-in",
    "Disallow: /sign-up",
    "",
    `Sitemap: ${normalized}/sitemap.xml`,
    "",
  ].join("\n");
}

export function buildRssFeedXml(params: {
  siteName: string;
  siteDescription: string;
  siteOrigin: string;
  items: RssPostItem[];
}): string {
  const normalized = params.siteOrigin.replace(/\/+$/, "");
  const selfUrl = `${normalized}/rss.xml`;
  const lastBuildDate =
    params.items[0]?.publishedAt.toUTCString() ?? new Date().toUTCString();

  const itemsXml = params.items
    .map((item) => {
      const categoryXml = item.categories
        .map((cat) => `      <category>${escapeXml(cat)}</category>`)
        .join("\n");
      return [
        "    <item>",
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.url)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>`,
        `      <description>${escapeXml(item.description)}</description>`,
        `      <author>${escapeXml(item.authorName)}</author>`,
        `      <pubDate>${item.publishedAt.toUTCString()}</pubDate>`,
        ...(categoryXml ? [categoryXml] : []),
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(params.siteName)}</title>`,
    `    <link>${escapeXml(normalized)}</link>`,
    `    <description>${escapeXml(params.siteDescription)}</description>`,
    "    <language>en</language>",
    `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />`,
    itemsXml,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
