import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  categories,
  comments,
  media,
  pages,
  pageViewsDaily,
  postCategories,
  posts,
  postTags,
  redirects,
  revisions,
  siteDomains,
  sites,
  subscribers,
  tags,
  user,
} from "@/db/schema";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { escapeEmailHtml } from "@/lib/newsletter/tokens";
import {
  isSafeHref,
  isSafeImageSrc,
  type TiptapBlockNode,
  type TiptapDoc,
  type TiptapInlineNode,
  type TiptapMark,
} from "@/lib/posts/content";
import { buildPublicSiteOrigin } from "@/lib/public/hosts";
import { getEnv } from "@/env";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";

function renderMarks(textHtml: string, marks?: TiptapMark[]): string {
  if (!marks || marks.length === 0) {
    return textHtml;
  }
  let out = textHtml;
  for (const mark of marks) {
    if (mark.type === "bold") out = `<strong>${out}</strong>`;
    else if (mark.type === "italic") out = `<em>${out}</em>`;
    else if (mark.type === "underline") out = `<u>${out}</u>`;
    else if (mark.type === "strike") out = `<s>${out}</s>`;
    else if (mark.type === "code") out = `<code>${out}</code>`;
    else if (mark.type === "link" && isSafeHref(mark.attrs.href)) {
      out = `<a href="${escapeEmailHtml(mark.attrs.href)}">${out}</a>`;
    }
  }
  return out;
}

function renderInline(nodes?: TiptapInlineNode[]): string {
  if (!nodes) return "";
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "<br />";
      if (node.type === "image" && isSafeImageSrc(node.attrs.src)) {
        return `<img src="${escapeEmailHtml(node.attrs.src)}" alt="${escapeEmailHtml(node.attrs.alt ?? "")}" />`;
      }
      if (node.type === "text") {
        return renderMarks(escapeEmailHtml(node.text), node.marks);
      }
      return "";
    })
    .join("");
}

function renderBlocks(blocks?: TiptapBlockNode[]): string {
  if (!blocks) return "";
  return blocks
    .map((block) => {
      switch (block.type) {
        case "paragraph":
          return `<p>${renderInline(block.content)}</p>`;
        case "heading":
          return `<h${block.attrs.level}>${renderInline(block.content)}</h${block.attrs.level}>`;
        case "blockquote":
          return `<blockquote>${renderBlocks(block.content)}</blockquote>`;
        case "bulletList":
          return `<ul>${(block.content ?? [])
            .map((li) => `<li>${renderBlocks(li.content)}</li>`)
            .join("")}</ul>`;
        case "orderedList":
          return `<ol>${(block.content ?? [])
            .map((li) => `<li>${renderBlocks(li.content)}</li>`)
            .join("")}</ol>`;
        case "codeBlock":
          return `<pre><code>${(block.content ?? [])
            .map((t) => escapeEmailHtml(t.text))
            .join("")}</code></pre>`;
        case "horizontalRule":
          return "<hr />";
        case "image":
          return isSafeImageSrc(block.attrs.src)
            ? `<figure><img src="${escapeEmailHtml(block.attrs.src)}" alt="${escapeEmailHtml(block.attrs.alt ?? "")}" /></figure>`
            : "";
        case "embed":
          return `<figure><iframe src="${escapeEmailHtml(block.attrs.src)}" title="${escapeEmailHtml(block.attrs.title ?? "Embed")}"></iframe></figure>`;
        case "table":
          return `<table>${(block.content ?? [])
            .map(
              (row) =>
                `<tr>${(row.content ?? [])
                  .map((cell) => {
                    const tag = cell.type === "tableHeader" ? "th" : "td";
                    return `<${tag}>${renderBlocks(cell.content)}</${tag}>`;
                  })
                  .join("")}</tr>`,
            )
            .join("")}</table>`;
        default:
          return "";
      }
    })
    .join("\n");
}

export function tiptapDocToSafeHtml(doc: TiptapDoc): string {
  return renderBlocks(doc.content);
}

function cdata(value: string): string {
  return `<![CDATA[${value.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toWpDate(date: Date | null | undefined): string {
  if (!date) return "0000-00-00 00:00:00";
  return date.toISOString().replace("T", " ").slice(0, 19);
}

async function loadExportDataset(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
) {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "site:update_settings");

  const [
    siteRows,
    domainRows,
    catRows,
    tagRows,
    postRows,
    pageRows,
    revRows,
    postCatRows,
    postTagRows,
    commentRows,
    subscriberRows,
    redirectRows,
    mediaRows,
    analyticsRows,
  ] = await Promise.all([
    db
      .select({
        id: sites.id,
        name: sites.name,
        slug: sites.slug,
        tagline: sites.tagline,
        accentColor: sites.accentColor,
        themeConfig: sites.themeConfig,
        createdAt: sites.createdAt,
      })
      .from(sites)
      .where(and(eq(sites.id, ctx.siteId), isNull(sites.deletedAt)))
      .limit(1),
    db
      .select({
        hostname: siteDomains.hostname,
        status: siteDomains.status,
        sslStatus: siteDomains.sslStatus,
        isPrimary: siteDomains.isPrimary,
      })
      .from(siteDomains)
      .where(eq(siteDomains.siteId, ctx.siteId)),
    db
      .select({
        id: categories.id,
        parentId: categories.parentId,
        name: categories.name,
        slug: categories.slug,
        description: categories.description,
      })
      .from(categories)
      .where(eq(categories.siteId, ctx.siteId))
      .orderBy(asc(categories.name)),
    db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
      })
      .from(tags)
      .where(eq(tags.siteId, ctx.siteId))
      .orderBy(asc(tags.name)),
    db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        excerpt: posts.excerpt,
        contentJson: posts.contentJson,
        status: posts.status,
        isPaid: posts.isPaid,
        coverImageUrl: posts.coverImageUrl,
        coverImageAlt: posts.coverImageAlt,
        seoTitle: posts.seoTitle,
        seoDescription: posts.seoDescription,
        canonicalUrl: posts.canonicalUrl,
        noIndex: posts.noIndex,
        readingTimeMinutes: posts.readingTimeMinutes,
        authorName: user.name,
        authorEmail: user.email,
        scheduledAt: posts.scheduledAt,
        publishedAt: posts.publishedAt,
        createdAt: posts.createdAt,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .leftJoin(user, eq(posts.authorId, user.id))
      .where(and(eq(posts.siteId, ctx.siteId), isNull(posts.deletedAt)))
      .orderBy(desc(posts.createdAt)),
    db
      .select({
        id: pages.id,
        title: pages.title,
        slug: pages.slug,
        contentJson: pages.contentJson,
        status: pages.status,
        showInNav: pages.showInNav,
        navOrder: pages.navOrder,
        seoTitle: pages.seoTitle,
        seoDescription: pages.seoDescription,
        authorName: user.name,
        authorEmail: user.email,
        publishedAt: pages.publishedAt,
        createdAt: pages.createdAt,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .leftJoin(user, eq(pages.authorId, user.id))
      .where(and(eq(pages.siteId, ctx.siteId), isNull(pages.deletedAt)))
      .orderBy(asc(pages.navOrder), asc(pages.title)),
    db
      .select({
        id: revisions.id,
        postId: revisions.postId,
        pageId: revisions.pageId,
        version: revisions.version,
        title: revisions.title,
        slug: revisions.slug,
        excerpt: revisions.excerpt,
        contentJson: revisions.contentJson,
        changeSummary: revisions.changeSummary,
        createdAt: revisions.createdAt,
      })
      .from(revisions)
      .where(eq(revisions.siteId, ctx.siteId))
      .orderBy(asc(revisions.version)),
    db
      .select({
        postId: postCategories.postId,
        categoryId: postCategories.categoryId,
      })
      .from(postCategories)
      .where(eq(postCategories.siteId, ctx.siteId)),
    db
      .select({
        postId: postTags.postId,
        tagId: postTags.tagId,
      })
      .from(postTags)
      .where(eq(postTags.siteId, ctx.siteId)),
    db
      .select({
        id: comments.id,
        postId: comments.postId,
        parentId: comments.parentId,
        authorName: comments.authorName,
        authorEmail: comments.authorEmail,
        body: comments.body,
        status: comments.status,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .where(and(eq(comments.siteId, ctx.siteId), isNull(comments.deletedAt)))
      .orderBy(asc(comments.createdAt)),
    db
      .select({
        id: subscribers.id,
        email: subscribers.email,
        name: subscribers.name,
        status: subscribers.status,
        confirmedAt: subscribers.confirmedAt,
        unsubscribedAt: subscribers.unsubscribedAt,
        createdAt: subscribers.createdAt,
      })
      .from(subscribers)
      .where(eq(subscribers.siteId, ctx.siteId))
      .orderBy(asc(subscribers.createdAt)),
    db
      .select({
        fromPath: redirects.fromPath,
        toPath: redirects.toPath,
        statusCode: redirects.statusCode,
        isActive: redirects.isActive,
      })
      .from(redirects)
      .where(eq(redirects.siteId, ctx.siteId)),
    db
      .select({
        id: media.id,
        storageKey: media.storageKey,
        originalFilename: media.originalFilename,
        mimeType: media.mimeType,
        sizeBytes: media.sizeBytes,
        width: media.width,
        height: media.height,
        altText: media.altText,
        createdAt: media.createdAt,
      })
      .from(media)
      .where(
        and(
          eq(media.siteId, ctx.siteId),
          eq(media.status, "ready"),
          isNull(media.deletedAt),
        ),
      ),
    db
      .select({
        totalViews: sql<number>`COALESCE(SUM(${pageViewsDaily.views}), 0)::int`,
      })
      .from(pageViewsDaily)
      .where(eq(pageViewsDaily.siteId, ctx.siteId)),
  ]);

  const site = siteRows[0];
  if (!site) {
    throw new HttpError(404, "Site not found");
  }

  return {
    site,
    domains: domainRows,
    categories: catRows,
    tags: tagRows,
    posts: postRows,
    pages: pageRows,
    revisions: revRows,
    postCategories: postCatRows,
    postTags: postTagRows,
    comments: commentRows,
    subscribers: subscriberRows,
    redirects: redirectRows,
    media: mediaRows,
    totalViews: Number(analyticsRows[0]?.totalViews ?? 0),
  };
}

/**
 * Exports the entire tenant site as portable JSON (no secrets or token hashes).
 */
export async function buildFullSiteExportJson(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<{ filename: string; json: string }> {
  const data = await loadExportDataset(db, siteId, userId);
  const catById = new Map(data.categories.map((c) => [c.id, c.slug]));
  const tagById = new Map(data.tags.map((t) => [t.id, t.slug]));

  const payload = {
    format: "blogexpo-export-v1",
    exportedAt: new Date().toISOString(),
    site: data.site,
    domains: data.domains,
    categories: data.categories,
    tags: data.tags,
    posts: data.posts.map((post) => ({
      ...post,
      contentHtml: tiptapDocToSafeHtml(post.contentJson),
      categories: data.postCategories
        .filter((pc) => pc.postId === post.id)
        .map((pc) => catById.get(pc.categoryId))
        .filter(Boolean),
      tags: data.postTags
        .filter((pt) => pt.postId === post.id)
        .map((pt) => tagById.get(pt.tagId))
        .filter(Boolean),
    })),
    pages: data.pages.map((page) => ({
      ...page,
      contentHtml: tiptapDocToSafeHtml(page.contentJson),
    })),
    revisions: data.revisions,
    comments: data.comments,
    // Security: verification & unsubscribe token hashes intentionally omitted.
    subscribers: data.subscribers,
    redirects: data.redirects,
    media: data.media,
    analytics: { totalViews: data.totalViews },
  };

  return {
    filename: `blogexpo-${data.site.slug}-export.json`,
    json: JSON.stringify(payload, null, 2),
  };
}

/**
 * Exports posts, pages, authors, categories, tags, and threaded comments as a
 * standard WordPress WXR 1.2 XML file for full portability.
 */
export async function buildFullSiteExportWxr(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
): Promise<{ filename: string; xml: string }> {
  const data = await loadExportDataset(db, siteId, userId);
  const env = getEnv();
  const origin = buildPublicSiteOrigin(
    data.site.slug,
    env.ROOT_DOMAIN,
    env.APP_URL,
  ).replace(/\/+$/, "");

  const catById = new Map(data.categories.map((c) => [c.id, c]));
  const tagById = new Map(data.tags.map((t) => [t.id, t]));
  const authors = new Map<string, { login: string; email: string; name: string }>();

  for (const row of [...data.posts, ...data.pages]) {
    if (row.authorEmail) {
      authors.set(row.authorEmail, {
        login: row.authorEmail.split("@")[0] ?? "author",
        email: row.authorEmail,
        name: row.authorName ?? "Author",
      });
    }
  }

  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">',
    "<channel>",
    `<title>${xmlEscape(data.site.name)}</title>`,
    `<link>${xmlEscape(origin)}</link>`,
    `<description>${xmlEscape(data.site.tagline ?? "")}</description>`,
    `<pubDate>${new Date().toUTCString()}</pubDate>`,
    "<wp:wxr_version>1.2</wp:wxr_version>",
  ];

  let authorNum = 1;
  for (const a of authors.values()) {
    parts.push(
      `<wp:author><wp:author_id>${authorNum}</wp:author_id><wp:author_login>${cdata(a.login)}</wp:author_login><wp:author_email>${cdata(a.email)}</wp:author_email><wp:author_display_name>${cdata(a.name)}</wp:author_display_name></wp:author>`,
    );
    authorNum += 1;
  }

  for (const cat of data.categories) {
    const parentSlug = cat.parentId ? (catById.get(cat.parentId)?.slug ?? "") : "";
    parts.push(
      `<wp:category><wp:category_nicename>${cdata(cat.slug)}</wp:category_nicename><wp:category_parent>${cdata(parentSlug)}</wp:category_parent><wp:cat_name>${cdata(cat.name)}</wp:cat_name></wp:category>`,
    );
  }

  for (const tag of data.tags) {
    parts.push(
      `<wp:tag><wp:tag_slug>${cdata(tag.slug)}</wp:tag_slug><wp:tag_name>${cdata(tag.name)}</wp:tag_name></wp:tag>`,
    );
  }

  let wpId = 1;
  const commentWpId = new Map<string, number>();

  for (const post of data.posts) {
    const thisId = wpId;
    wpId += 1;
    const wpStatus =
      post.status === "published"
        ? "publish"
        : post.status === "scheduled"
          ? "future"
          : "draft";
    const postComments = data.comments.filter((c) => c.postId === post.id);
    const authorLogin = post.authorEmail?.split("@")[0] ?? "author";

    const itemLines = [
      "<item>",
      `<title>${xmlEscape(post.title)}</title>`,
      `<link>${xmlEscape(`${origin}/${post.slug}`)}</link>`,
      `<dc:creator>${cdata(authorLogin)}</dc:creator>`,
      `<content:encoded>${cdata(tiptapDocToSafeHtml(post.contentJson))}</content:encoded>`,
      `<excerpt:encoded>${cdata(post.excerpt ?? "")}</excerpt:encoded>`,
      `<wp:post_id>${thisId}</wp:post_id>`,
      `<wp:post_date_gmt>${toWpDate(post.publishedAt ?? post.createdAt)}</wp:post_date_gmt>`,
      `<wp:post_name>${cdata(post.slug)}</wp:post_name>`,
      `<wp:status>${wpStatus}</wp:status>`,
      "<wp:post_type>post</wp:post_type>",
    ];

    for (const pc of data.postCategories.filter((x) => x.postId === post.id)) {
      const cat = catById.get(pc.categoryId);
      if (cat) {
        itemLines.push(
          `<category domain="category" nicename="${xmlEscape(cat.slug)}">${cdata(cat.name)}</category>`,
        );
      }
    }
    for (const pt of data.postTags.filter((x) => x.postId === post.id)) {
      const tag = tagById.get(pt.tagId);
      if (tag) {
        itemLines.push(
          `<category domain="post_tag" nicename="${xmlEscape(tag.slug)}">${cdata(tag.name)}</category>`,
        );
      }
    }

    let cSeq = 1;
    for (const c of postComments) {
      const cId = thisId * 10000 + cSeq;
      cSeq += 1;
      commentWpId.set(c.id, cId);
      const pId = c.parentId ? (commentWpId.get(c.parentId) ?? 0) : 0;
      const wpApproved =
        c.status === "approved" ? "1" : c.status === "spam" ? "spam" : "0";
      itemLines.push(
        `<wp:comment><wp:comment_id>${cId}</wp:comment_id><wp:comment_author>${cdata(c.authorName)}</wp:comment_author><wp:comment_author_email>${cdata(c.authorEmail ?? "")}</wp:comment_author_email><wp:comment_date_gmt>${toWpDate(c.createdAt)}</wp:comment_date_gmt><wp:comment_content>${cdata(c.body)}</wp:comment_content><wp:comment_approved>${wpApproved}</wp:comment_approved><wp:comment_parent>${pId}</wp:comment_parent></wp:comment>`,
      );
    }

    itemLines.push("</item>");
    parts.push(itemLines.join("\n"));
  }

  for (const page of data.pages) {
    const thisId = wpId;
    wpId += 1;
    const wpStatus = page.status === "published" ? "publish" : "draft";
    const authorLogin = page.authorEmail?.split("@")[0] ?? "author";
    parts.push(
      [
        "<item>",
        `<title>${xmlEscape(page.title)}</title>`,
        `<link>${xmlEscape(`${origin}/${page.slug}`)}</link>`,
        `<dc:creator>${cdata(authorLogin)}</dc:creator>`,
        `<content:encoded>${cdata(tiptapDocToSafeHtml(page.contentJson))}</content:encoded>`,
        `<wp:post_id>${thisId}</wp:post_id>`,
        `<wp:post_date_gmt>${toWpDate(page.publishedAt ?? page.createdAt)}</wp:post_date_gmt>`,
        `<wp:post_name>${cdata(page.slug)}</wp:post_name>`,
        `<wp:status>${wpStatus}</wp:status>`,
        "<wp:post_type>page</wp:post_type>",
        "</item>",
      ].join("\n"),
    );
  }

  parts.push("</channel>", "</rss>");
  return {
    filename: `blogexpo-${data.site.slug}-wordpress.xml`,
    xml: parts.join("\n"),
  };
}
