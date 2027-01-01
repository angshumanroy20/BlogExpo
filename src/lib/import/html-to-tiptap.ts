import {
  EMPTY_TIPTAP_DOC,
  isSafeHref,
  isSafeImageSrc,
  parseSafeEmbedUrl,
  tiptapDocSchema,
  type TiptapBlockNode,
  type TiptapDoc,
  type TiptapInlineNode,
  type TiptapListItemNode,
  type TiptapMark,
  type TiptapTableCellNode,
  type TiptapTableHeaderNode,
  type TiptapTableRowNode,
} from "@/lib/posts/content";
import type { ImportReportEntry } from "./types";

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
  laquo: "«",
  raquo: "»",
};

export function decodeHtmlEntities(input: string): string {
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
      return HTML_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

interface HtmlToken {
  type: "open" | "close" | "self" | "text";
  tag?: string;
  attrs?: Record<string, string>;
  value?: string;
}

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of raw.matchAll(attrPattern)) {
    const key = match[1]?.toLowerCase();
    if (!key) continue;
    const rawVal = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function tokenizeHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let cursor = 0;

  while (cursor < html.length) {
    const lt = html.indexOf("<", cursor);
    if (lt === -1) {
      const text = html.slice(cursor);
      if (text) tokens.push({ type: "text", value: text });
      break;
    }
    if (lt > cursor) {
      tokens.push({ type: "text", value: html.slice(cursor, lt) });
    }
    // Strip HTML comments (already inspected Gutenberg comments upstream).
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      cursor = endComment === -1 ? html.length : endComment + 3;
      continue;
    }
    const gt = html.indexOf(">", lt + 1);
    if (gt === -1) {
      tokens.push({ type: "text", value: html.slice(lt) });
      break;
    }
    const rawTag = html.slice(lt + 1, gt).trim();
    cursor = gt + 1;
    if (!rawTag) continue;

    if (rawTag.startsWith("/")) {
      const name = rawTag.slice(1).trim().split(/\s+/)[0]?.toLowerCase();
      if (name) tokens.push({ type: "close", tag: name });
      continue;
    }
    const selfClosing = rawTag.endsWith("/");
    const cleanBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const firstSpace = cleanBody.search(/\s/);
    const tagName = (
      firstSpace === -1 ? cleanBody : cleanBody.slice(0, firstSpace)
    ).toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/i.test(tagName)) {
      tokens.push({ type: "text", value: `<${rawTag}>` });
      continue;
    }
    const attrs =
      firstSpace === -1 ? {} : parseAttrs(cleanBody.slice(firstSpace + 1));
    tokens.push({
      type: selfClosing || VOID_TAGS.has(tagName) ? "self" : "open",
      tag: tagName,
      attrs,
    });
  }

  return tokens;
}

const KNOWN_SKIPPED_TEXT_SHORTCODES =
  /\[(gallery|contact-form-7|wpforms|gravityform|rev_slider|vc_[a-z0-9_]+|et_pb_[a-z0-9_]+|embed|audio|video|playlist|woocommerce_[a-z0-9_]+|[a-z][a-z0-9_-]*_[a-z0-9_-]+)(?:\s[^\]]*)?\](?:[\s\S]*?\[\/\1\])?/gi;

const GENERIC_ATTR_SHORTCODE =
  /\[([a-z][a-z0-9_-]{1,32})\s+[a-z][a-z0-9_-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s\]]+)[^\]]*\](?:[\s\S]*?\[\/\1\])?/gi;

const NON_SHORTCODE_NAMES = new Set(["sic", "note", "ref", "todo", "x"]);

export interface ConvertHtmlResult {
  doc: TiptapDoc;
  report: ImportReportEntry[];
}

export function convertWordPressHtmlToTiptap(
  rawHtml: string,
  meta: {
    itemTitle: string;
    itemSlug: string;
    resolveImageUrl?: (src: string) => string | null;
  },
): ConvertHtmlResult {
  const report: ImportReportEntry[] = [];
  const pushReport = (kind: ImportReportEntry["kind"], detail: string) => {
    report.push({
      kind,
      itemTitle: meta.itemTitle,
      itemSlug: meta.itemSlug,
      detail: detail.slice(0, 240),
    });
  };

  let html = rawHtml.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!html) {
    return { doc: EMPTY_TIPTAP_DOC, report };
  }

  // 1. Report unknown dynamic Gutenberg blocks that have no inner HTML markup.
  const gutenbergDynamicPattern =
    /<!--\s*wp:([a-z0-9-]+\/[a-z0-9-]+)(?:\s+\{[\s\S]*?\})?\s*\/-->/gi;
  for (const match of html.matchAll(gutenbergDynamicPattern)) {
    const blockName = match[1] ?? "";
    if (!/^(?:core\/(?:separator|spacer|more|nextpage))$/i.test(blockName)) {
      pushReport(
        "shortcode",
        `Dynamic Gutenberg block "wp:${blockName}" could not be converted.`,
      );
    }
  }
  html = html.replace(/<!--\s*\/?wp:[\s\S]*?-->/gi, "");

  // 2. Unwrap [caption ...]...[/caption] so inner image & caption text survive.
  html = html.replace(
    /\[caption[^\]]*\]([\s\S]*?)\[\/caption\]/gi,
    (_m, inner: string) => inner.trim(),
  );

  // 3. Remove dangerous raw tags completely BEFORE tokenization.
  const dangerousBlockPattern =
    /<(script|style|object|applet|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi;
  html = html.replace(dangerousBlockPattern, (_m, tag: string) => {
    pushReport(
      "unsafe_html",
      `Stripped unsafe <${tag.toLowerCase()}> block during import.`,
    );
    return "";
  });
  html = html.replace(/<(script|style|object|embed)\b[^>]*\/?>/gi, (_m, tag: string) => {
    pushReport(
      "unsafe_html",
      `Stripped unsafe <${tag.toLowerCase()}> tag during import.`,
    );
    return "";
  });

  // 4. Protect <pre>/<code> regions from shortcode stripping.
  const codePlaceholders: string[] = [];
  html = html.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, (match) => {
    const idx = codePlaceholders.push(match) - 1;
    return `__BLOGEXPO_CODE_BLOCK_${idx}__`;
  });

  // Detect and report shortcodes (replace with plain note-free removal).
  const reportedShortcodes = new Set<string>();
  const handleShortcode = (full: string, rawName: string) => {
    const name = rawName.toLowerCase();
    if (NON_SHORTCODE_NAMES.has(name)) {
      return full;
    }
    const label = `[${name}]`;
    if (!reportedShortcodes.has(label)) {
      reportedShortcodes.add(label);
      pushReport(
        "shortcode",
        `Removed unsupported shortcode ${label} (${full.slice(0, 80)}).`,
      );
    }
    return "";
  };
  html = html.replace(KNOWN_SKIPPED_TEXT_SHORTCODES, handleShortcode);
  html = html.replace(GENERIC_ATTR_SHORTCODE, handleShortcode);

  // Restore protected code blocks.
  html = html.replace(/__BLOGEXPO_CODE_BLOCK_(\d+)__/g, (_m, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10);
    return codePlaceholders[idx] ?? "";
  });

  // 5. Classic WordPress wpautop fallback: if no block HTML tags exist, split paragraphs on blank lines.
  const hasBlockTags =
    /<\/?(?:p|div|h[1-6]|ul|ol|li|blockquote|pre|table|figure|hr|iframe|img)\b/i.test(
      html,
    );
  if (!hasBlockTags) {
    const paras = html
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length > 0);
    html = paras.map((p) => `<p>${p.replace(/\n/g, "<br/>")}</p>`).join("\n");
  }

  const tokens = tokenizeHtml(html);
  const blocks: TiptapBlockNode[] = [];
  let cursor = 0;

  const pushTextNode = (
    target: TiptapInlineNode[],
    rawText: string,
    marks: TiptapMark[],
  ) => {
    const decoded = decodeHtmlEntities(rawText);
    if (!decoded) return;
    const node: TiptapInlineNode =
      marks.length > 0
        ? { type: "text", text: decoded, marks: [...marks] }
        : { type: "text", text: decoded };
    target.push(node);
  };

  const resolveImgNode = (
    attrs: Record<string, string>,
  ): { type: "image"; attrs: { src: string; alt: string | null; title: string | null } } | null => {
    const rawSrc = (attrs.src ?? "").trim();
    if (!rawSrc) return null;
    if (!isSafeImageSrc(rawSrc)) {
      pushReport(
        "unsafe_html",
        `Removed image with unsafe URL scheme (${rawSrc.slice(0, 60)}).`,
      );
      return null;
    }
    const mapped = meta.resolveImageUrl ? meta.resolveImageUrl(rawSrc) : rawSrc;
    const finalSrc = mapped ?? rawSrc;
    if (!isSafeImageSrc(finalSrc)) {
      return null;
    }
    return {
      type: "image",
      attrs: {
        src: finalSrc.slice(0, 2048),
        alt: attrs.alt ? attrs.alt.slice(0, 300) : null,
        title: attrs.title ? attrs.title.slice(0, 200) : null,
      },
    };
  };

  const parseInlineUntil = (
    stopTags: Set<string>,
    activeMarks: TiptapMark[],
    depth: number,
    ownTag?: string,
  ): TiptapInlineNode[] => {
    const inline: TiptapInlineNode[] = [];
    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      if (!tok) break;
      if (tok.type === "close" && tok.tag && stopTags.has(tok.tag)) {
        // Only consume our own closing tag; leave ancestor closing tags for the caller.
        if (tok.tag === ownTag) {
          cursor += 1;
        }
        break;
      }
      if (
        (tok.type === "open" || tok.type === "self") &&
        tok.tag &&
        BLOCK_TAG_SET.has(tok.tag)
      ) {
        break;
      }
      cursor += 1;
      if (tok.type === "text" && tok.value) {
        pushTextNode(inline, tok.value, activeMarks);
      } else if (tok.type === "self" && tok.tag === "br") {
        inline.push({ type: "hardBreak" });
      } else if (tok.type === "self" && tok.tag === "img") {
        const img = resolveImgNode(tok.attrs ?? {});
        if (img) inline.push(img);
      } else if (tok.type === "open" && tok.tag && depth < 8) {
        const nextMarks = [...activeMarks];
        if (tok.tag === "strong" || tok.tag === "b") {
          nextMarks.push({ type: "bold" });
        } else if (tok.tag === "em" || tok.tag === "i") {
          nextMarks.push({ type: "italic" });
        } else if (tok.tag === "u") {
          nextMarks.push({ type: "underline" });
        } else if (tok.tag === "s" || tok.tag === "del" || tok.tag === "strike") {
          nextMarks.push({ type: "strike" });
        } else if (tok.tag === "code") {
          nextMarks.push({ type: "code" });
        } else if (tok.tag === "a") {
          const href = (tok.attrs?.href ?? "").trim();
          if (href && isSafeHref(href)) {
            nextMarks.push({
              type: "link",
              attrs: { href: href.slice(0, 2048) },
            });
          } else if (href) {
            pushReport(
              "unsafe_html",
              `Stripped unsafe link URL (${href.slice(0, 60)}).`,
            );
          }
        }
        const nestedStop = new Set([...stopTags, tok.tag]);
        inline.push(...parseInlineUntil(nestedStop, nextMarks, depth + 1, tok.tag));
      }
    }
    return inline;
  };

  const collectRawTextUntil = (stopTag: string): string => {
    const parts: string[] = [];
    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      if (!tok) break;
      cursor += 1;
      if (tok.type === "close" && tok.tag === stopTag) {
        break;
      }
      if (tok.type === "text" && tok.value) {
        parts.push(tok.value);
      } else if (tok.type === "self" && tok.tag === "br") {
        parts.push("\n");
      }
    }
    return decodeHtmlEntities(parts.join(""));
  };

  const parseList = (ordered: boolean, depth: number): TiptapBlockNode => {
    const stopTag = ordered ? "ol" : "ul";
    const items: TiptapListItemNode[] = [];
    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      if (!tok) break;
      if (tok.type === "close" && tok.tag === stopTag) {
        cursor += 1;
        break;
      }
      if (tok.type === "open" && tok.tag === "li") {
        cursor += 1;
        const innerBlocks = parseBlocksUntil(new Set(["li"]), depth + 1);
        items.push({
          type: "listItem",
          content:
            innerBlocks.length > 0 ? innerBlocks : [{ type: "paragraph" }],
        });
        continue;
      }
      cursor += 1;
    }
    return ordered
      ? { type: "orderedList", content: items }
      : { type: "bulletList", content: items };
  };

  const parseTable = (depth: number): TiptapBlockNode => {
    const rows: TiptapTableRowNode[] = [];
    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      if (!tok) break;
      if (tok.type === "close" && tok.tag === "table") {
        cursor += 1;
        break;
      }
      if (tok.type === "open" && tok.tag === "tr") {
        cursor += 1;
        const cells: Array<TiptapTableHeaderNode | TiptapTableCellNode> = [];
        while (cursor < tokens.length) {
          const cellTok = tokens[cursor];
          if (!cellTok) break;
          if (cellTok.type === "close" && cellTok.tag === "tr") {
            cursor += 1;
            break;
          }
          if (
            cellTok.type === "open" &&
            (cellTok.tag === "th" || cellTok.tag === "td")
          ) {
            const isHeader = cellTok.tag === "th";
            cursor += 1;
            const inline = parseInlineUntil(
              new Set([cellTok.tag, "tr", "table"]),
              [],
              depth + 1,
              cellTok.tag,
            );
            const cellContent: TiptapBlockNode[] = [
              {
                type: "paragraph",
                ...(inline.length > 0 ? { content: inline } : {}),
              },
            ];
            cells.push(
              isHeader
                ? { type: "tableHeader", content: cellContent }
                : { type: "tableCell", content: cellContent },
            );
            continue;
          }
          cursor += 1;
        }
        if (cells.length > 0) {
          rows.push({ type: "tableRow", content: cells });
        }
        continue;
      }
      cursor += 1;
    }
    return { type: "table", content: rows };
  };

  const parseBlocksUntil = (
    stopTags: Set<string>,
    depth: number,
  ): TiptapBlockNode[] => {
    const out: TiptapBlockNode[] = [];
    if (depth > 8) {
      // Prevent exceeding MAX_TREE_DEPTH on hostile/broken nested HTML.
      const fallbackText = parseInlineUntil(stopTags, [], depth);
      if (fallbackText.length > 0) {
        out.push({ type: "paragraph", content: fallbackText });
      }
      return out;
    }

    while (cursor < tokens.length) {
      const loopStart = cursor;
      const tok = tokens[cursor];
      if (!tok) break;
      if (tok.type === "close" && tok.tag && stopTags.has(tok.tag)) {
        cursor += 1;
        break;
      }
      if (tok.type === "close") {
        cursor += 1;
        continue;
      }

      if (tok.type === "self" && tok.tag === "hr") {
        cursor += 1;
        out.push({ type: "horizontalRule" });
        continue;
      }
      if (tok.type === "self" && tok.tag === "img") {
        cursor += 1;
        const img = resolveImgNode(tok.attrs ?? {});
        if (img) out.push(img);
        continue;
      }
      if (tok.type === "open" && tok.tag === "iframe") {
        const src = (tok.attrs?.src ?? "").trim();
        cursor += 1;
        collectRawTextUntil("iframe");
        const parsedEmbed = src ? parseSafeEmbedUrl(src) : null;
        if (parsedEmbed) {
          out.push({
            type: "embed",
            attrs: {
              src: parsedEmbed.src,
              provider: parsedEmbed.provider,
              title: tok.attrs?.title ? tok.attrs.title.slice(0, 200) : null,
            },
          });
        } else {
          pushReport(
            "unsupported_embed",
            `Removed unsupported iframe embed (${src.slice(0, 80) || "empty src"}).`,
          );
        }
        continue;
      }
      if (tok.type === "open" && tok.tag === "pre") {
        cursor += 1;
        const codeText = collectRawTextUntil("pre").replace(/^\n+|\n+$/g, "");
        if (codeText) {
          out.push({
            type: "codeBlock",
            content: [{ type: "text", text: codeText.slice(0, 90_000) }],
          });
        }
        continue;
      }
      if (tok.type === "open" && tok.tag && /^h[1-6]$/.test(tok.tag)) {
        const rawLevel = Number.parseInt(tok.tag.slice(1), 10);
        const level: 2 | 3 | 4 =
          rawLevel <= 2 ? 2 : rawLevel === 3 ? 3 : 4;
        cursor += 1;
        const inline = parseInlineUntil(new Set([tok.tag]), [], depth + 1, tok.tag);
        if (inline.length > 0) {
          out.push({ type: "heading", attrs: { level }, content: inline });
        }
        continue;
      }
      if (tok.type === "open" && tok.tag === "p") {
        cursor += 1;
        const inline = parseInlineUntil(new Set(["p"]), [], depth + 1, "p");
        if (inline.length === 1 && inline[0]?.type === "image") {
          out.push(inline[0]);
        } else if (inline.length > 0) {
          const textOnly = inline
            .map((n) => (n.type === "text" ? n.text : "x"))
            .join("")
            .trim();
          if (textOnly.length > 0) {
            out.push({ type: "paragraph", content: inline });
          }
        }
        continue;
      }
      if (tok.type === "open" && tok.tag === "blockquote") {
        cursor += 1;
        const inner = parseBlocksUntil(new Set(["blockquote"]), depth + 1);
        if (inner.length > 0) {
          out.push({ type: "blockquote", content: inner });
        }
        continue;
      }
      if (tok.type === "open" && tok.tag === "ul") {
        cursor += 1;
        out.push(parseList(false, depth + 1));
        continue;
      }
      if (tok.type === "open" && tok.tag === "ol") {
        cursor += 1;
        out.push(parseList(true, depth + 1));
        continue;
      }
      if (tok.type === "open" && tok.tag === "table") {
        cursor += 1;
        const table = parseTable(depth + 1);
        if (table.type === "table" && (table.content?.length ?? 0) > 0) {
          out.push(table);
        }
        continue;
      }
      if (
        tok.type === "open" &&
        tok.tag &&
        (tok.tag === "figure" ||
          tok.tag === "div" ||
          tok.tag === "section" ||
          tok.tag === "article" ||
          tok.tag === "main")
      ) {
        cursor += 1;
        out.push(...parseBlocksUntil(new Set([tok.tag]), depth + 1));
        continue;
      }
      if (tok.type === "open" && tok.tag === "figcaption") {
        cursor += 1;
        const captionInline = parseInlineUntil(
          new Set(["figcaption"]),
          [{ type: "italic" }],
          depth + 1,
          "figcaption",
        );
        if (captionInline.length > 0) {
          out.push({ type: "paragraph", content: captionInline });
        }
        continue;
      }
      if (
        tok.type === "open" &&
        tok.tag &&
        (tok.tag === "li" || tok.tag === "tr" || tok.tag === "td" || tok.tag === "th")
      ) {
        cursor += 1;
        continue;
      }

      // Stray inline content at block level → wrap into a paragraph.
      const inline = parseInlineUntil(stopTags, [], depth + 1);
      const meaningful = inline.some((node) =>
        node.type === "text" ? node.text.trim().length > 0 : true,
      );
      if (meaningful) {
        out.push({ type: "paragraph", content: inline });
      }
      if (cursor === loopStart) {
        cursor += 1;
      }
    }

    return out;
  };

  blocks.push(...parseBlocksUntil(new Set(), 0));

  const candidateDoc: TiptapDoc =
    blocks.length > 0 ? { type: "doc", content: blocks } : EMPTY_TIPTAP_DOC;

  const validated = tiptapDocSchema.safeParse(candidateDoc);
  if (validated.success) {
    return { doc: validated.data, report };
  }

  pushReport(
    "malformed_html",
    `Content could not satisfy strict Tiptap schema (${validated.error.issues[0]?.message ?? "invalid structure"}); saved plain text fallback.`,
  );
  const plainFallback = decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50_000);

  return {
    doc: plainFallback
      ? {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: plainFallback }] }],
        }
      : EMPTY_TIPTAP_DOC,
    report,
  };
}

const BLOCK_TAG_SET = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "figure",
  "figcaption",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "table",
  "tr",
  "td",
  "th",
  "hr",
  "iframe",
]);
