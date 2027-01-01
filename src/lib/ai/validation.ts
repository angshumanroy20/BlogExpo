import { z } from "zod";

export const AI_FEATURES = [
  "title_ideas",
  "outline",
  "grammar_fixes",
  "meta_description",
  "alt_text",
] as const;

export type AiFeature = (typeof AI_FEATURES)[number];

export const AI_PROVIDERS = [
  "openai_compatible",
  "gemini",
  "anthropic",
] as const;

export type AiProviderName = (typeof AI_PROVIDERS)[number];

export const titleIdeasRequestSchema = z
  .object({
    feature: z.literal("title_ideas"),
    title: z.string().trim().max(200).optional(),
    topic: z.string().trim().max(400).optional(),
    content: z.string().trim().max(20_000).optional(),
    tone: z
      .enum(["clear", "editorial", "technical", "conversational"])
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      Boolean(
        (v.title && v.title.length > 0) ||
          (v.topic && v.topic.length > 0) ||
          (v.content && v.content.length > 0),
      ),
    { message: "Provide a title, topic, or draft content for title ideas." },
  );

export const outlineRequestSchema = z
  .object({
    feature: z.literal("outline"),
    title: z.string().trim().max(200).optional(),
    topic: z.string().trim().max(1_000).optional(),
    content: z.string().trim().max(20_000).optional(),
  })
  .strict()
  .refine(
    (v) =>
      Boolean(
        (v.title && v.title.length > 0) ||
          (v.topic && v.topic.length > 0) ||
          (v.content && v.content.length > 0),
      ),
    { message: "Provide a title, topic, or draft content for an outline." },
  );

export const grammarFixesRequestSchema = z
  .object({
    feature: z.literal("grammar_fixes"),
    text: z
      .string()
      .trim()
      .min(1, "Add some text before checking grammar.")
      .max(12_000, "Grammar checks are limited to 12,000 characters per request."),
  })
  .strict();

export const metaDescriptionRequestSchema = z
  .object({
    feature: z.literal("meta_description"),
    title: z.string().trim().max(200).optional(),
    excerpt: z.string().trim().max(600).optional(),
    content: z.string().trim().max(20_000).optional(),
  })
  .strict()
  .refine(
    (v) =>
      Boolean(
        (v.title && v.title.length > 0) ||
          (v.excerpt && v.excerpt.length > 0) ||
          (v.content && v.content.length > 0),
      ),
    {
      message:
        "Provide a title, excerpt, or draft content for a meta description.",
    },
  );

// Accepts verified site-scoped mediaId and/or metadata only (never arbitrary URLs).
export const altTextRequestSchema = z
  .object({
    feature: z.literal("alt_text"),
    mediaId: z.uuid("Invalid media ID").optional(),
    filename: z.string().trim().max(260).optional(),
    context: z.string().trim().max(500).optional(),
    postTitle: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine(
    (v) =>
      Boolean(
        v.mediaId ||
          (v.filename && v.filename.length > 0) ||
          (v.context && v.context.length > 0) ||
          (v.postTitle && v.postTitle.length > 0),
      ),
    { message: "Provide a media item or image description context." },
  );

export const aiSuggestRequestSchema = z.discriminatedUnion("feature", [
  titleIdeasRequestSchema,
  outlineRequestSchema,
  grammarFixesRequestSchema,
  metaDescriptionRequestSchema,
  altTextRequestSchema,
]);

export type AiSuggestRequest = z.infer<typeof aiSuggestRequestSchema>;

function clampText(value: string, maxLen: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trimEnd();
}

export const titleIdeasOutputSchema = z.object({
  titles: z
    .array(z.string().transform((s) => clampText(s, 120)).pipe(z.string().min(3)))
    .min(1)
    .max(8),
});

export const outlineSectionOutputSchema = z.object({
  level: z.union([z.literal(2), z.literal(3)]),
  heading: z.string().transform((s) => clampText(s, 140)).pipe(z.string().min(1)),
  notes: z.string().transform((s) => clampText(s, 300)).default(""),
});

export const outlineOutputSchema = z.object({
  sections: z.array(outlineSectionOutputSchema).min(1).max(12),
});

export const grammarChangeSchema = z.object({
  original: z.string().max(500),
  suggestion: z.string().max(500),
  reason: z.string().max(300),
});

export const grammarFixesOutputSchema = z.object({
  correctedText: z.string().min(1).max(15_000),
  summary: z.string().transform((s) => clampText(s, 400)).default("Grammar and clarity suggestions"),
  changes: z.array(grammarChangeSchema).max(30).default([]),
});

export const metaDescriptionOutputSchema = z.object({
  descriptions: z
    .array(
      z
        .string()
        .transform((s) => clampText(s, 160))
        .pipe(z.string().min(10)),
    )
    .min(1)
    .max(3),
});

export const altTextOutputSchema = z.object({
  altText: z
    .string()
    .transform((s) => clampText(s, 140))
    .pipe(z.string().min(3)),
  alternatives: z
    .array(
      z
        .string()
        .transform((s) => clampText(s, 140))
        .pipe(z.string().min(3)),
    )
    .max(3)
    .default([]),
});

export type TitleIdeasOutput = z.infer<typeof titleIdeasOutputSchema>;
export type OutlineSection = z.infer<typeof outlineSectionOutputSchema>;
export type OutlineOutput = z.infer<typeof outlineOutputSchema>;
export type GrammarFixesOutput = z.infer<typeof grammarFixesOutputSchema>;
export type MetaDescriptionOutput = z.infer<typeof metaDescriptionOutputSchema>;
export type AltTextOutput = z.infer<typeof altTextOutputSchema>;

export type AiSuggestionOutput =
  | TitleIdeasOutput
  | OutlineOutput
  | GrammarFixesOutput
  | MetaDescriptionOutput
  | AltTextOutput;
