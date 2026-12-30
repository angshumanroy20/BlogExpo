import { z } from "zod";
import { normalizeSlug } from "@/lib/sites/validation";
import {
  EMPTY_TIPTAP_DOC,
  isSafeImageSrc,
  tiptapDocSchema,
} from "./content";

export const POST_STATUSES = [
  "draft",
  "in_review",
  "published",
  "archived",
] as const;

export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_TRANSITION_ACTIONS = [
  "submit_review",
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

const optionalText = (max: number) =>
  z.string().trim().max(max).nullish();

const optionalImageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === "" || isSafeImageSrc(value), {
    message: "Cover image URL must use http://, https://, or a relative path",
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
    coverImageUrl: optionalImageUrl,
    coverImageAlt: optionalText(300),
    seoTitle: optionalText(120),
    seoDescription: optionalText(320),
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
    coverImageUrl: optionalImageUrl,
    coverImageAlt: optionalText(300),
    seoTitle: optionalText(120),
    seoDescription: optionalText(320),
    expectedUpdatedAt: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.slug !== undefined ||
      data.excerpt !== undefined ||
      data.contentJson !== undefined ||
      data.coverImageUrl !== undefined ||
      data.coverImageAlt !== undefined ||
      data.seoTitle !== undefined ||
      data.seoDescription !== undefined,
    { message: "Provide at least one field to update" },
  );

export const transitionPostStatusSchema = z
  .object({
    action: z.enum(POST_TRANSITION_ACTIONS),
  })
  .strict();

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
    case "publish":
      return currentStatus === "draft" ||
        currentStatus === "in_review" ||
        currentStatus === "archived"
        ? "published"
        : null;
    case "unpublish":
      return currentStatus === "published" ? "draft" : null;
    case "archive":
      return currentStatus !== "archived" ? "archived" : null;
    case "restore_draft":
      return currentStatus === "in_review" || currentStatus === "archived"
        ? "draft"
        : null;
  }
}
