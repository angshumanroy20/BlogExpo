import { z } from "zod";

const MAX_CONTENT_BYTES = 500_000;
const MAX_TREE_DEPTH = 14;

export function isSafeHref(raw: string): boolean {
  const value = raw.trim();
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  if (value.startsWith("/")) {
    // Reject protocol-relative // and backslash-prefixed /\ (browser normalizes to //).
    return !value.startsWith("//") && !value.includes("\\");
  }
  if (value.startsWith("\\")) {
    return false;
  }
  if (value.startsWith("#")) {
    return true;
  }
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

export function isSafeImageSrc(raw: string): boolean {
  const value = raw.trim();
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.includes("\\");
  }
  if (value.startsWith("\\")) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_PATTERN = /^[0-9]{5,12}$/;

/**
 * Normalizes a user-supplied YouTube or Vimeo URL into a strict canonical
 * privacy-friendly embed URL. Returns null for any unsupported or unsafe URL.
 */
export function parseSafeEmbedUrl(
  raw: string,
): { src: string; provider: "youtube" | "vimeo" } | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "youtu.be") {
    const id = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    if (YOUTUBE_ID_PATTERN.test(id)) {
      return {
        src: `https://www.youtube-nocookie.com/embed/${id}`,
        provider: "youtube",
      };
    }
    return null;
  }

  if (
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "youtube-nocookie.com" ||
    host === "www.youtube-nocookie.com"
  ) {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v") ?? "";
      if (YOUTUBE_ID_PATTERN.test(id)) {
        return {
          src: `https://www.youtube-nocookie.com/embed/${id}`,
          provider: "youtube",
        };
      }
      return null;
    }
    const embedMatch = /^\/embed\/([a-zA-Z0-9_-]{11})$/.exec(parsed.pathname);
    if (embedMatch?.[1]) {
      return {
        src: `https://www.youtube-nocookie.com/embed/${embedMatch[1]}`,
        provider: "youtube",
      };
    }
    return null;
  }

  if (host === "vimeo.com" || host === "www.vimeo.com") {
    const id = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    if (VIMEO_ID_PATTERN.test(id)) {
      return {
        src: `https://player.vimeo.com/video/${id}`,
        provider: "vimeo",
      };
    }
    return null;
  }

  if (host === "player.vimeo.com") {
    const match = /^\/video\/([0-9]{5,12})$/.exec(parsed.pathname);
    if (match?.[1]) {
      return {
        src: `https://player.vimeo.com/video/${match[1]}`,
        provider: "vimeo",
      };
    }
    return null;
  }

  return null;
}

export function isAllowedCanonicalEmbedSrc(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.search || parsed.hash) {
      return false;
    }
    if (
      parsed.hostname === "www.youtube-nocookie.com" &&
      /^\/embed\/[a-zA-Z0-9_-]{11}$/.test(parsed.pathname)
    ) {
      return true;
    }
    if (
      parsed.hostname === "player.vimeo.com" &&
      /^\/video\/[0-9]{5,12}$/.test(parsed.pathname)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const linkMarkSchema = z
  .object({
    type: z.literal("link"),
    attrs: z
      .object({
        href: z.string().min(1).max(2048).refine(isSafeHref, {
          message:
            "Link URL must use http://, https://, mailto:, or a relative path",
        }),
        target: z.enum(["_blank", "_self"]).nullish(),
        rel: z.string().max(100).nullish(),
      })
      .strict(),
  })
  .strict();

export const simpleMarkSchema = z
  .object({
    type: z.enum(["bold", "italic", "underline", "strike", "code"]),
  })
  .strict();

export const tiptapMarkSchema = z.union([simpleMarkSchema, linkMarkSchema]);
export type TiptapMark = z.infer<typeof tiptapMarkSchema>;

export interface TiptapTextNode {
  type: "text";
  text: string;
  marks?: TiptapMark[];
}

export interface TiptapHardBreakNode {
  type: "hardBreak";
}

export interface TiptapHorizontalRuleNode {
  type: "horizontalRule";
}

export interface TiptapImageNode {
  type: "image";
  attrs: {
    src: string;
    alt?: string | null;
    title?: string | null;
  };
}

export interface TiptapEmbedNode {
  type: "embed";
  attrs: {
    src: string;
    provider: "youtube" | "vimeo";
    title?: string | null;
  };
}

export interface TiptapHeadingNode {
  type: "heading";
  attrs: {
    level: 2 | 3 | 4;
  };
  content?: TiptapInlineNode[];
}

export interface TiptapParagraphNode {
  type: "paragraph";
  content?: TiptapInlineNode[];
}

export interface TiptapCodeBlockNode {
  type: "codeBlock";
  attrs?: {
    language?: string | null;
  };
  content?: TiptapTextNode[];
}

export interface TiptapBlockquoteNode {
  type: "blockquote";
  content?: TiptapBlockNode[];
}

export interface TiptapListItemNode {
  type: "listItem";
  content?: TiptapBlockNode[];
}

export interface TiptapBulletListNode {
  type: "bulletList";
  content?: TiptapListItemNode[];
}

export interface TiptapOrderedListNode {
  type: "orderedList";
  attrs?: {
    start?: number | null;
    type?: string | null;
  };
  content?: TiptapListItemNode[];
}

export interface TiptapTableCellAttrs {
  colspan?: number | null;
  rowspan?: number | null;
  colwidth?: number[] | null;
}

export interface TiptapTableCellNode {
  type: "tableCell";
  attrs?: TiptapTableCellAttrs;
  content?: TiptapBlockNode[];
}

export interface TiptapTableHeaderNode {
  type: "tableHeader";
  attrs?: TiptapTableCellAttrs;
  content?: TiptapBlockNode[];
}

export interface TiptapTableRowNode {
  type: "tableRow";
  content?: Array<TiptapTableHeaderNode | TiptapTableCellNode>;
}

export interface TiptapTableNode {
  type: "table";
  content?: TiptapTableRowNode[];
}

export type TiptapInlineNode =
  | TiptapTextNode
  | TiptapHardBreakNode
  | TiptapImageNode;

export type TiptapBlockNode =
  | TiptapParagraphNode
  | TiptapHeadingNode
  | TiptapBlockquoteNode
  | TiptapBulletListNode
  | TiptapOrderedListNode
  | TiptapCodeBlockNode
  | TiptapHorizontalRuleNode
  | TiptapImageNode
  | TiptapEmbedNode
  | TiptapTableNode;

export interface TiptapDoc {
  type: "doc";
  content: TiptapBlockNode[];
}

const textNodeSchema: z.ZodType<TiptapTextNode> = z
  .object({
    type: z.literal("text"),
    text: z.string().max(100_000),
    marks: z.array(tiptapMarkSchema).max(10).optional(),
  })
  .strict();

const hardBreakNodeSchema: z.ZodType<TiptapHardBreakNode> = z
  .object({
    type: z.literal("hardBreak"),
  })
  .strict();

const horizontalRuleNodeSchema: z.ZodType<TiptapHorizontalRuleNode> = z
  .object({
    type: z.literal("horizontalRule"),
  })
  .strict();

const imageNodeSchema: z.ZodType<TiptapImageNode> = z
  .object({
    type: z.literal("image"),
    attrs: z
      .object({
        src: z.string().min(1).max(2048).refine(isSafeImageSrc, {
          message: "Image URL must use http://, https://, or a relative path",
        }),
        alt: z.string().max(300).nullish(),
        title: z.string().max(200).nullish(),
      })
      .strict(),
  })
  .strict();

const embedNodeSchema: z.ZodType<TiptapEmbedNode> = z
  .object({
    type: z.literal("embed"),
    attrs: z
      .object({
        src: z.string().min(1).max(2048).refine(isAllowedCanonicalEmbedSrc, {
          message: "Embed URL must be a canonical YouTube or Vimeo embed URL",
        }),
        provider: z.enum(["youtube", "vimeo"]),
        title: z.string().max(200).nullish(),
      })
      .strict(),
  })
  .strict();

const inlineNodeSchema: z.ZodType<TiptapInlineNode> = z.union([
  textNodeSchema,
  hardBreakNodeSchema,
  imageNodeSchema,
]);

const paragraphNodeSchema: z.ZodType<TiptapParagraphNode> = z
  .object({
    type: z.literal("paragraph"),
    content: z.array(inlineNodeSchema).optional(),
  })
  .strict();

const headingNodeSchema: z.ZodType<TiptapHeadingNode> = z
  .object({
    type: z.literal("heading"),
    attrs: z
      .object({
        level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
      })
      .strict(),
    content: z.array(inlineNodeSchema).optional(),
  })
  .strict();

const codeBlockNodeSchema: z.ZodType<TiptapCodeBlockNode> = z
  .object({
    type: z.literal("codeBlock"),
    attrs: z
      .object({
        language: z.string().max(40).nullish(),
      })
      .strict()
      .optional(),
    content: z.array(textNodeSchema).optional(),
  })
  .strict();

const tableCellAttrsSchema = z
  .object({
    colspan: z.number().int().min(1).max(20).nullish(),
    rowspan: z.number().int().min(1).max(20).nullish(),
    colwidth: z.array(z.number().int().positive().max(2000)).max(20).nullish(),
  })
  .strict();

const tableCellNodeSchema: z.ZodType<TiptapTableCellNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("tableCell"),
      attrs: tableCellAttrsSchema.optional(),
      content: z.array(blockNodeSchema).optional(),
    })
    .strict(),
);

const tableHeaderNodeSchema: z.ZodType<TiptapTableHeaderNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("tableHeader"),
      attrs: tableCellAttrsSchema.optional(),
      content: z.array(blockNodeSchema).optional(),
    })
    .strict(),
);

const tableRowNodeSchema: z.ZodType<TiptapTableRowNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("tableRow"),
      content: z
        .array(z.union([tableHeaderNodeSchema, tableCellNodeSchema]))
        .max(20)
        .optional(),
    })
    .strict(),
);

const tableNodeSchema: z.ZodType<TiptapTableNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("table"),
      content: z.array(tableRowNodeSchema).max(100).optional(),
    })
    .strict(),
);

const blockNodeSchema: z.ZodType<TiptapBlockNode> = z.lazy(() =>
  z.union([
    paragraphNodeSchema,
    headingNodeSchema,
    blockquoteNodeSchema,
    bulletListNodeSchema,
    orderedListNodeSchema,
    codeBlockNodeSchema,
    horizontalRuleNodeSchema,
    imageNodeSchema,
    embedNodeSchema,
    tableNodeSchema,
  ]),
);

const listItemNodeSchema: z.ZodType<TiptapListItemNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("listItem"),
      content: z.array(blockNodeSchema).optional(),
    })
    .strict(),
);

const blockquoteNodeSchema: z.ZodType<TiptapBlockquoteNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("blockquote"),
      content: z.array(blockNodeSchema).optional(),
    })
    .strict(),
);

const bulletListNodeSchema: z.ZodType<TiptapBulletListNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("bulletList"),
      content: z.array(listItemNodeSchema).optional(),
    })
    .strict(),
);

const orderedListNodeSchema: z.ZodType<TiptapOrderedListNode> = z.lazy(() =>
  z
    .object({
      type: z.literal("orderedList"),
      attrs: z
        .object({
          start: z.number().int().min(1).max(10_000).nullish(),
          type: z.string().max(10).nullish(),
        })
        .strict()
        .optional(),
      content: z.array(listItemNodeSchema).optional(),
    })
    .strict(),
);

function getMaxDepth(node: unknown, current = 0): number {
  if (current > MAX_TREE_DEPTH) {
    return current;
  }
  if (!node || typeof node !== "object") {
    return current;
  }
  const content = (node as { content?: unknown }).content;
  if (!Array.isArray(content) || content.length === 0) {
    return current;
  }
  let max = current;
  for (const child of content) {
    const childDepth = getMaxDepth(child, current + 1);
    if (childDepth > max) {
      max = childDepth;
    }
    if (max > MAX_TREE_DEPTH) {
      return max;
    }
  }
  return max;
}

export const tiptapDocSchema: z.ZodType<TiptapDoc> = z
  .object({
    type: z.literal("doc"),
    content: z.array(blockNodeSchema).max(2000),
  })
  .strict()
  .refine((doc) => getMaxDepth(doc) <= MAX_TREE_DEPTH, {
    message: `Document nesting exceeds maximum depth of ${MAX_TREE_DEPTH}`,
  })
  .refine((doc) => JSON.stringify(doc).length <= MAX_CONTENT_BYTES, {
    message: "Document content exceeds 500 KB limit",
  });

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

function collectPlainText(node: unknown, parts: string[]): void {
  if (!node || typeof node !== "object") {
    return;
  }
  const record = node as { type?: unknown; text?: unknown; content?: unknown };
  if (record.type === "text" && typeof record.text === "string") {
    parts.push(record.text);
  }
  if (Array.isArray(record.content)) {
    for (const child of record.content) {
      collectPlainText(child, parts);
    }
    parts.push(" ");
  }
}

export function extractPlainText(doc: TiptapDoc): string {
  const parts: string[] = [];
  collectPlainText(doc, parts);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function calculateReadingTimeMinutes(doc: TiptapDoc): number {
  const text = extractPlainText(doc);
  if (!text) {
    return 1;
  }
  const words = text.split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 200));
}
