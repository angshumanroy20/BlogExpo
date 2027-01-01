export type ImportJobStatus =
  | "queued"
  | "processing"
  | "paused"
  | "completed"
  | "failed";

export type ImportReportKind =
  | "shortcode"
  | "unsafe_html"
  | "unsupported_embed"
  | "image_external"
  | "image_failed"
  | "image_blocked_ssrf"
  | "author_unmatched"
  | "post_skipped"
  | "comment_skipped"
  | "redirect_skipped"
  | "duplicate_slug"
  | "xxe_stripped"
  | "malformed_html";

export interface ImportReportEntry {
  kind: ImportReportKind;
  itemTitle: string;
  itemSlug: string;
  detail: string;
}

export interface ImportStats {
  postsImported: number;
  pagesImported: number;
  categoriesImported: number;
  tagsImported: number;
  commentsImported: number;
  imagesImported: number;
  redirectsCreated: number;
  skipped: number;
}

export interface WxrAuthor {
  login: string;
  email: string;
  displayName: string;
}

export interface WxrTerm {
  slug: string;
  name: string;
  parentSlug?: string | null;
  description?: string | null;
}

export interface WxrComment {
  wpCommentId: string;
  wpParentId: string;
  authorName: string;
  authorEmail: string;
  body: string;
  dateGmt: string | null;
  status: "approved" | "pending" | "spam" | "trash";
}

export interface WxrItem {
  wpId: string;
  postType: "post" | "page" | "attachment";
  title: string;
  slug: string;
  link: string;
  contentRaw: string;
  excerptRaw: string;
  status: string;
  dateGmt: string | null;
  authorLogin: string;
  categories: Array<{ slug: string; name: string }>;
  tags: Array<{ slug: string; name: string }>;
  comments: WxrComment[];
  attachmentUrl: string | null;
  thumbnailWpId: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
}

export interface NormalizedWxrBundle {
  siteTitle: string;
  siteLink: string;
  authors: WxrAuthor[];
  categories: WxrTerm[];
  tags: WxrTerm[];
  attachments: WxrItem[];
  entries: WxrItem[];
  initialReport: ImportReportEntry[];
}

export interface ImportItemMap {
  categoryIds: Record<string, string>;
  tagIds: Record<string, string>;
  attachmentUrls: Record<string, { url: string; mediaId: string | null; alt: string }>;
  postIds: Record<string, string>;
  commentIds: Record<string, string>;
}

export interface ImportJobSummary {
  id: string;
  sourceFilename: string;
  status: ImportJobStatus;
  totalItems: number;
  processedItems: number;
  cursorIndex: number;
  stats: ImportStats;
  report: ImportReportEntry[];
  lastError: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function createEmptyImportStats(): ImportStats {
  return {
    postsImported: 0,
    pagesImported: 0,
    categoriesImported: 0,
    tagsImported: 0,
    commentsImported: 0,
    imagesImported: 0,
    redirectsCreated: 0,
    skipped: 0,
  };
}

export function createEmptyImportItemMap(): ImportItemMap {
  return {
    categoryIds: {},
    tagIds: {},
    attachmentUrls: {},
    postIds: {},
    commentIds: {},
  };
}
