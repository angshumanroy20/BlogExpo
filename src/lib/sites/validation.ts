import { z } from "zod";
import { ASSIGNABLE_NON_OWNER_ROLES } from "@/lib/permissions";

export const RESERVED_SITE_SLUGS: ReadonlySet<string> = new Set([
  "www",
  "app",
  "admin",
  "api",
  "auth",
  "mail",
  "email",
  "smtp",
  "static",
  "cdn",
  "assets",
  "media",
  "images",
  "blog",
  "blogs",
  "docs",
  "help",
  "support",
  "status",
  "dashboard",
  "login",
  "signin",
  "sign-in",
  "signup",
  "sign-up",
  "signout",
  "sign-out",
  "logout",
  "settings",
  "account",
  "billing",
  "system",
  "root",
  "null",
  "undefined",
  "blogexpo",
]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function normalizeSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 48);
}

export const siteSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Slug must be at least 3 characters")
  .max(48, "Slug must be 48 characters or fewer")
  .regex(
    SLUG_PATTERN,
    "Slug may only use lowercase letters, numbers, and single hyphens",
  )
  .refine((slug) => !slug.includes("--"), {
    message: "Slug cannot contain consecutive hyphens",
  })
  .refine((slug) => !RESERVED_SITE_SLUGS.has(slug), {
    message: "This subdomain slug is reserved",
  });

export const siteIdSchema = z.uuid("Invalid site ID");

export const createSiteSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Site name must be at least 2 characters")
      .max(80, "Site name must be 80 characters or fewer"),
    slug: siteSlugSchema,
  })
  .strict();

export const updateSiteSettingsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Site name must be at least 2 characters")
      .max(80, "Site name must be 80 characters or fewer")
      .optional(),
    tagline: z
      .string()
      .trim()
      .max(160, "Tagline must be 160 characters or fewer")
      .optional(),
    accentColor: z
      .string()
      .trim()
      .regex(HEX_COLOR_PATTERN, "Accent color must be a 6-digit hex color")
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.tagline !== undefined ||
      data.accentColor !== undefined,
    { message: "Provide at least one setting to update" },
  );

export const deleteSiteSchema = z
  .object({
    confirmSlug: z.string().trim().toLowerCase().min(1),
  })
  .strict();

export const inviteMemberSchema = z
  .object({
    email: z.email("Enter a valid email address").max(254),
    role: z.enum(ASSIGNABLE_NON_OWNER_ROLES),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(ASSIGNABLE_NON_OWNER_ROLES),
  })
  .strict();

export const signUpSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(80, "Name must be 80 characters or fewer"),
    email: z.email("Enter a valid email address").max(254),
    password: z
      .string()
      .min(10, "Password must be at least 10 characters")
      .max(128, "Password must be 128 characters or fewer"),
  })
  .strict();

export const signInSchema = z
  .object({
    email: z.email("Enter a valid email address").max(254),
    password: z.string().min(1, "Password is required").max(128),
  })
  .strict();

export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteSettingsInput = z.infer<typeof updateSiteSettingsSchema>;
export type DeleteSiteInput = z.infer<typeof deleteSiteSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
