import { z } from "zod";

export const COMMENT_STATUSES = ["pending", "approved", "spam"] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const COMMENT_MODERATION_ACTIONS = [
  "approve",
  "spam",
  "pending",
  "delete",
] as const;
export type CommentModerationAction =
  (typeof COMMENT_MODERATION_ACTIONS)[number];

export const commentIdSchema = z.uuid("Invalid comment ID");

export const submitCommentSchema = z
  .object({
    postSlug: z.string().trim().min(1).max(160),
    parentId: z.uuid("Invalid parent comment ID").optional().nullable(),
    authorName: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(80, "Name must be 80 characters or fewer"),
    authorEmail: z
      .union([z.email("Enter a valid email address").max(254), z.literal("")])
      .optional(),
    body: z
      .string()
      .trim()
      .min(2, "Comment must be at least 2 characters")
      .max(2000, "Comment must be 2000 characters or fewer"),
    // Hidden honeypot field — humans leave it empty.
    website: z.string().max(200).optional(),
    // Client render timestamp used for bot-speed check.
    formLoadedAt: z.number().int().positive().optional(),
  })
  .strict();

export type SubmitCommentInput = z.infer<typeof submitCommentSchema>;

export const moderateCommentSchema = z
  .object({
    action: z.enum(COMMENT_MODERATION_ACTIONS),
  })
  .strict();

export const commentStatusFilterSchema = z.enum(COMMENT_STATUSES).optional();

export interface SpamCheckResult {
  isSpam: boolean;
  reason?: "honeypot" | "too_fast" | "excess_links" | "spam_pattern";
}

const MIN_HUMAN_SUBMIT_MS = 1500;
const LINK_PATTERN = /(?:https?:\/\/|www\.)\S+/gi;
const REPEATED_CHAR_PATTERN = /(.)\1{12,}/;
const SPAM_PHRASE_PATTERN =
  /\b(?:casino online|free crypto|guaranteed profit|buy followers|cheap viagra|whatsapp me now|telegram signal)\b/i;

/**
 * Lightweight, deterministic server-side spam heuristics (zero external APIs).
 */
export function detectCommentSpam(params: {
  authorName: string;
  body: string;
  website?: string;
  formLoadedAt?: number;
  nowMs?: number;
}): SpamCheckResult {
  if (params.website && params.website.trim().length > 0) {
    return { isSpam: true, reason: "honeypot" };
  }

  const now = params.nowMs ?? Date.now();
  if (params.formLoadedAt !== undefined) {
    const elapsed = now - params.formLoadedAt;
    if (elapsed >= 0 && elapsed < MIN_HUMAN_SUBMIT_MS) {
      return { isSpam: true, reason: "too_fast" };
    }
  }

  const linkMatches = params.body.match(LINK_PATTERN);
  if (linkMatches && linkMatches.length > 2) {
    return { isSpam: true, reason: "excess_links" };
  }

  const combined = `${params.authorName}\n${params.body}`;
  if (
    REPEATED_CHAR_PATTERN.test(params.body) ||
    SPAM_PHRASE_PATTERN.test(combined)
  ) {
    return { isSpam: true, reason: "spam_pattern" };
  }

  return { isSpam: false };
}

export function isCommentStatus(value: string): value is CommentStatus {
  return (COMMENT_STATUSES as readonly string[]).includes(value);
}
