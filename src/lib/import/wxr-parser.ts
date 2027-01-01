import { sanitizeRelativeRedirectPath } from "@/lib/public/hosts";
import { normalizeSlug } from "@/lib/sites/validation";
import type {
  ImportReportEntry,
  NormalizedWxrBundle,
  WxrAuthor,
  WxrComment,
  WxrItem,
  WxrTerm,
} from "./types";

export const MAX_WXR_BYTES = 10 * 1024 * 1024; // 10 MB

const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function decodeXmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    (match, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      return NAMED_XML_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

/**
 * Unwraps CDATA sections verbatim and decodes standard XML entities outside
 * CDATA blocks. Never expands custom DTD entities (XXE-immune).
 */
function unwrapXmlValue(raw: string): string {
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < raw.length) {
    const start = raw.indexOf("<![CDATA[", cursor);
    if (start === -1) {
      parts.push(decodeXmlEntities(raw.slice(cursor)));
      break;
    }
    if (start > cursor) {
      parts.push(decodeXmlEntities(raw.slice(cursor, start)));
    }
    const end = raw.indexOf("]]>", start + 9);
    if (end === -1) {
      parts.push(raw.slice(start + 9));
      break;
    }
    parts.push(raw.slice(start + 9, end));
    cursor = end + 3;
  }
  return parts.join("").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractTagRaw(xml: string, tagName: string): string | null {
  const escaped = escapeRegex(tagName);
  const pattern = new RegExp(
    `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
    "i",
  );
  const match = pattern.exec(xml);
  return match?.[1] ?? null;
}

function extractTagText(xml: string, tagName: string): string {
  const raw = extractTagRaw(xml, tagName);
  return raw === null ? "" : unwrapXmlValue(raw);
}

function extractAllBlocks(
  xml: string,
  tagName: string,
): Array<{ attrs: string; body: string }> {
  const escaped = escapeRegex(tagName);
  const pattern = new RegExp(
    `<${escaped}(\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
    "gi",
  );
  const results: Array<{ attrs: string; body: string }> = [];
  for (const match of xml.matchAll(pattern)) {
    results.push({ attrs: match[1] ?? "", body: match[2] ?? "" });
  }
  return results;
}

function getAttrValue(attrString: string, attrName: string): string {
  const escaped = escapeRegex(attrName);
  const pattern = new RegExp(
    `\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i",
  );
  const match = pattern.exec(attrString);
  return decodeXmlEntities(match?.[1] ?? match?.[2] ?? "");
}

function parseWpDate(rawGmt: string, fallbackPubDate: string): string | null {
  const gmt = rawGmt.trim();
  if (gmt && !gmt.startsWith("0000-00-00")) {
    const isoCandidate = gmt.includes("T") ? gmt : `${gmt.replace(" ", "T")}Z`;
    const date = new Date(isoCandidate);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  const pub = fallbackPubDate.trim();
  if (pub) {
    const date = new Date(pub);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  return null;
}

export function extractOldRedirectPath(
  linkUrl: string,
  newSlug: string,
): string | null {
  const raw = linkUrl.trim();
  if (!raw) {
    return null;
  }
  let pathname: string;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    pathname = parsed.pathname;
  } catch {
    if (!raw.startsWith("/")) {
      return null;
    }
    pathname = raw.split(/[?#]/, 1)[0] ?? "";
  }

  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, "");
  if (!normalized || normalized === "/") {
    return null;
  }
  const safe = sanitizeRelativeRedirectPath(normalized);
  if (!safe) {
    return null;
  }
  const target = `/${newSlug.toLowerCase()}`;
  if (safe === target) {
    return null;
  }
  return safe.slice(0, 300);
}

/**
 * Parses a WordPress WXR XML export safely with zero external dependencies and
 * complete immunity to XXE / DTD entity expansion attacks.
 */
export function parseWxrXml(rawXml: string): NormalizedWxrBundle {
  if (!rawXml || rawXml.trim().length === 0) {
    throw new Error("WXR XML file is empty");
  }
  if (Buffer.byteLength(rawXml, "utf8") > MAX_WXR_BYTES) {
    throw new Error("WXR XML file exceeds 10 MB limit");
  }

  const initialReport: ImportReportEntry[] = [];

  // Strip UTF-8 BOM and neutralize any DTD / ENTITY declarations (XXE defense).
  let xml = rawXml.replace(/^\uFEFF/, "");
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    xml = xml.replace(/<!DOCTYPE[\s\S]*?(?:\]>|>)/gi, "");
    xml = xml.replace(/<!ENTITY[\s\S]*?>/gi, "");
    initialReport.push({
      kind: "xxe_stripped",
      itemTitle: "XML Document",
      itemSlug: "",
      detail:
        "Stripped DOCTYPE/ENTITY declarations from XML header for XXE protection.",
    });
  }

  if (!/<rss\b/i.test(xml) && !/<channel\b/i.test(xml)) {
    throw new Error(
      "Invalid WordPress export file: missing <rss> or <channel> element.",
    );
  }

  // Separate top-level channel header metadata from <item> blocks.
  const firstItemIdx = xml.search(/<item(?:\s|>)/i);
  const channelHeader = firstItemIdx === -1 ? xml : xml.slice(0, firstItemIdx);

  const siteTitle = extractTagText(channelHeader, "title") || "Imported Site";
  const siteLink = extractTagText(channelHeader, "link");

  const authors: WxrAuthor[] = extractAllBlocks(channelHeader, "wp:author").map(
    ({ body }) => ({
      login: extractTagText(body, "wp:author_login"),
      email: extractTagText(body, "wp:author_email").toLowerCase(),
      displayName:
        extractTagText(body, "wp:author_display_name") ||
        extractTagText(body, "wp:author_login") ||
        "Author",
    }),
  );

  const categories: WxrTerm[] = extractAllBlocks(
    channelHeader,
    "wp:category",
  )
    .map(({ body }) => {
      const name = extractTagText(body, "wp:cat_name");
      const rawSlug = extractTagText(body, "wp:category_nicename") || name;
      const slug = normalizeSlug(rawSlug).slice(0, 100);
      const parentRaw = extractTagText(body, "wp:category_parent");
      return {
        slug,
        name: name || slug,
        parentSlug: parentRaw ? normalizeSlug(parentRaw).slice(0, 100) : null,
        description:
          extractTagText(body, "wp:category_description") || null,
      };
    })
    .filter((term) => term.slug.length > 0);

  const tags: WxrTerm[] = extractAllBlocks(channelHeader, "wp:tag")
    .map(({ body }) => {
      const name = extractTagText(body, "wp:tag_name");
      const rawSlug = extractTagText(body, "wp:tag_slug") || name;
      const slug = normalizeSlug(rawSlug).slice(0, 100);
      return {
        slug,
        name: name || slug,
        description: extractTagText(body, "wp:tag_description") || null,
      };
    })
    .filter((term) => term.slug.length > 0);

  const attachments: WxrItem[] = [];
  const entries: WxrItem[] = [];
  const itemBlocks = extractAllBlocks(xml, "item");

  for (const { body } of itemBlocks) {
    const rawType = extractTagText(body, "wp:post_type").toLowerCase();
    if (rawType !== "post" && rawType !== "page" && rawType !== "attachment") {
      continue;
    }

    const wpId = extractTagText(body, "wp:post_id");
    const title = extractTagText(body, "title") || "Untitled";
    const rawSlug = extractTagText(body, "wp:post_name") || title;
    const slug = normalizeSlug(rawSlug).slice(0, 120) || "untitled";
    const link = extractTagText(body, "link");
    const contentRaw = extractTagText(body, "content:encoded");
    const excerptRaw = extractTagText(body, "excerpt:encoded");
    const status = extractTagText(body, "wp:status").toLowerCase() || "draft";
    const dateGmt = parseWpDate(
      extractTagText(body, "wp:post_date_gmt"),
      extractTagText(body, "pubDate"),
    );
    const authorLogin = extractTagText(body, "dc:creator");
    const attachmentUrl = extractTagText(body, "wp:attachment_url") || null;

    // Parse postmeta for featured image + Yoast/RankMath SEO fields.
    let thumbnailWpId: string | null = null;
    let seoTitle: string | null = null;
    let seoDescription: string | null = null;
    let attachmentAlt: string | null = null;
    for (const meta of extractAllBlocks(body, "wp:postmeta")) {
      const key = extractTagText(meta.body, "wp:meta_key");
      const val = extractTagText(meta.body, "wp:meta_value");
      if (!val) continue;
      if (key === "_thumbnail_id") thumbnailWpId = val;
      else if (key === "_yoast_wpseo_title" || key === "rank_math_title") {
        seoTitle = seoTitle ?? val.slice(0, 120);
      } else if (
        key === "_yoast_wpseo_metadesc" ||
        key === "rank_math_description"
      ) {
        seoDescription = seoDescription ?? val.slice(0, 320);
      } else if (key === "_wp_attachment_image_alt") {
        attachmentAlt = val.slice(0, 300);
      }
    }

    const itemCats: Array<{ slug: string; name: string }> = [];
    const itemTags: Array<{ slug: string; name: string }> = [];
    for (const cat of extractAllBlocks(body, "category")) {
      const domain = getAttrValue(cat.attrs, "domain").toLowerCase();
      const name = unwrapXmlValue(cat.body);
      const nicename = getAttrValue(cat.attrs, "nicename") || name;
      const termSlug = normalizeSlug(nicename).slice(0, 100);
      if (!termSlug) continue;
      if (domain === "category") {
        itemCats.push({ slug: termSlug, name: name || termSlug });
      } else if (domain === "post_tag") {
        itemTags.push({ slug: termSlug, name: name || termSlug });
      }
    }

    const comments: WxrComment[] = extractAllBlocks(body, "wp:comment").map(
      (c) => {
        const approvedRaw = extractTagText(
          c.body,
          "wp:comment_approved",
        ).toLowerCase();
        const mappedStatus: WxrComment["status"] =
          approvedRaw === "1" || approvedRaw === "approve"
            ? "approved"
            : approvedRaw === "spam"
              ? "spam"
              : approvedRaw === "trash" || approvedRaw === "post-trashed"
                ? "trash"
                : "pending";
        return {
          wpCommentId: extractTagText(c.body, "wp:comment_id"),
          wpParentId: extractTagText(c.body, "wp:comment_parent") || "0",
          authorName:
            extractTagText(c.body, "wp:comment_author").slice(0, 80) ||
            "Anonymous",
          authorEmail: extractTagText(c.body, "wp:comment_author_email")
            .trim()
            .toLowerCase(),
          body: extractTagText(c.body, "wp:comment_content").slice(0, 2000),
          dateGmt: parseWpDate(
            extractTagText(c.body, "wp:comment_date_gmt"),
            extractTagText(c.body, "wp:comment_date"),
          ),
          status: mappedStatus,
        };
      },
    );

    const item: WxrItem = {
      wpId,
      postType: rawType,
      title,
      slug,
      link,
      contentRaw,
      excerptRaw: attachmentAlt ?? excerptRaw,
      status,
      dateGmt,
      authorLogin,
      categories: itemCats,
      tags: itemTags,
      comments,
      attachmentUrl,
      thumbnailWpId,
      seoTitle,
      seoDescription,
    };

    if (rawType === "attachment") {
      attachments.push(item);
    } else {
      entries.push(item);
    }
  }

  return {
    siteTitle,
    siteLink,
    authors,
    categories,
    tags,
    attachments,
    entries,
    initialReport,
  };
}
