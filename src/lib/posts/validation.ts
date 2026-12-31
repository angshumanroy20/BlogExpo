import { z } from "zod";
import { normalizeSlug } from "@/lib/sites/validation";
import {
  EMPTY_TIPTAP_DOC,
  isSafeHref,
  isSafeImageSrc,
  tiptapDocSchema,
} from "./content";

export const POST_STATUSES = [
  "draft",
  "in_review",
  "scheduled",
  "published",
  "archived",
] as const;

export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_TRANSITION_ACTIONS = [
  "submit_review",
  "schedule",
  "publish",
  "unpublish",
  "archive",
  "restore_draft",
] as const;

export type PostTransitionAction = (typeof POST_TRANSITION_ACTIONS)[number];

export const postIdSchema = z.uuid("Invalid post ID");

export const postSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Slug is required")
  .max(120, "Slug must be 120 characters or fewer")
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/,
    "Slug may only use lowercase letters, numbers, and single hyphens",
  )
  .refine((slug) => !slug.includes("--"), {
    message: "Slug cannot contain consecutive hyphens",
  });

const optionalText = (max: number) => z.string().trim().max(max).nullish();

const optionalImageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === "" || isSafeImageSrc(value), {
    message: "Cover image URL must use http://, https://, or a relative path",
  })
  .nullish();

const optionalCanonicalUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === "" || isSafeHref(value), {
    message: "Canonical URL must use http://, https://, or a relative path",
  })
  .nullish();

export function derivePostSlug(title: string): string {
  return normalizeSlug(title).slice(0, 120) || "untitled";
}

export const createPostSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title is required")
      .max(160, "Title must be 160 characters or fewer"),
    slug: postSlugSchema.optional(),
    excerpt: optionalText(320),
    contentJson: tiptapDocSchema.default(EMPTY_TIPTAP_DOC),
    coverMediaId: z.uuid().nullish(),
    coverImageUrl: optionalImageUrl,
    coverImageAlt: optionalText(300),
    seoTitle: optionalText(120),
    seoDescription: optionalText(320),
    canonicalUrl: optionalCanonicalUrl,
    ogImageMediaId: z.uuid().nullish(),
    noIndex: z.boolean().optional(),
    isPaid: z.boolean().optional(),
  })
  .strict();

export const updatePostSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title is required")
      .max(160, "Title must be 160 characters or fewer")
      .optional(),
    slug: postSlugSchema.optional(),
    excerpt: optionalText(320),
    contentJson: tiptapDocSchema.optional(),
    coverMediaId: z.uuid().nullish(),
    coverImageUrl: optionalImageUrl,
    coverImageAlt: optionalText(300),
    seoTitle: optionalText(120),
    seoDescription: optionalText(320),
    canonicalUrl: optionalCanonicalUrl,
    ogImageMediaId: z.uuid().nullish(),
    noIndex: z.boolean().optional(),
    isPaid: z.boolean().optional(),
    expectedUpdatedAt: z.iso.datetime().optional(),
    saveRevision: z.boolean().optional(),
    revisionSummary: z.string().trim().max(160).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.slug !== undefined ||
      data.excerpt !== undefined ||
      data.contentJson !== undefined ||
      data.coverMediaId !== undefined ||
      data.coverImageUrl !== undefined ||
      data.coverImageAlt !== undefined ||
      data.seoTitle !== undefined ||
      data.seoDescription !== undefined ||
      data.canonicalUrl !== undefined ||
      data.ogImageMediaId !== undefined ||
      data.noIndex !== undefined ||
      data.isPaid !== undefined,
    { message: "Provide at least one field to update" },
  );

export const transitionPostStatusSchema = z
  .object({
    action: z.enum(POST_TRANSITION_ACTIONS),
    scheduledAt: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (data) => data.action !== "schedule" || data.scheduledAt !== undefined,
    {
      message: "scheduledAt is required when scheduling a post",
      path: ["scheduledAt"],
    },
  );

export const revisionIdSchema = z.uuid("Invalid revision ID");

export const syncPostTagsSchema = z
  .object({
    tags: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Tag cannot be empty")
          .max(40, "Tag must be 40 characters or fewer"),
      )
      .max(15, "Maximum 15 tags per post"),
  })
  .strict();

export type SyncPostTagsInput = z.infer<typeof syncPostTagsSchema>;

export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const slug = normalizeSlug(trimmed);
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    result.push(trimmed.slice(0, 40));
    if (result.length >= 15) {
      break;
    }
  }
  return result;
}

export type CreatePostInput = z.infer<typeof createPostSchema>;
export type UpdatePostInput = z.infer<typeof updatePostSchema>;
export type TransitionPostStatusInput = z.infer<
  typeof transitionPostStatusSchema
>;

export function isPostStatus(value: string): value is PostStatus {
  return (POST_STATUSES as readonly string[]).includes(value);
}

export function resolvePostTransition(
  currentStatus: PostStatus,
  action: PostTransitionAction,
): PostStatus | null {
  switch (action) {
    case "submit_review":
      return currentStatus === "draft" ? "in_review" : null;
    case "schedule":
      return currentStatus === "draft" || currentStatus === "in_review"
        ? "scheduled"
        : null;
    case "publish":
      return currentStatus === "draft" ||
        currentStatus === "in_review" ||
        currentStatus === "scheduled" ||
        currentStatus === "archived"
        ? "published"
        : null;
    case "unpublish":
      return currentStatus === "published" || currentStatus === "scheduled"
        ? "draft"
        : null;
    case "archive":
      return currentStatus !== "archived" ? "archived" : null;
    case "restore_draft":
      return currentStatus === "in_review" ||
        currentStatus === "scheduled" ||
        currentStatus === "archived"
        ? "draft"
        : null;
  }
}
