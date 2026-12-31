import { z } from "zod";
import { isSafeHref, isSafeImageSrc } from "@/lib/posts/content";

export const THEME_IDS = ["editorial", "minimal", "magazine"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const FONT_PAIRINGS = [
  "editorial-serif",
  "system-sans",
  "classic-mixed",
  "modern-mono",
] as const;
export type FontPairing = (typeof FONT_PAIRINGS)[number];

export const BACKGROUND_TINTS = ["default", "warm", "cool", "paper"] as const;
export type BackgroundTint = (typeof BACKGROUND_TINTS)[number];

export const HOMEPAGE_LAYOUTS = ["list", "grid", "featured-list"] as const;
export type HomepageLayout = (typeof HOMEPAGE_LAYOUTS)[number];

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const themeNavLinkSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "Navigation label is required")
      .max(24, "Navigation label must be 24 characters or fewer"),
    href: z
      .string()
      .trim()
      .min(1, "Navigation link is required")
      .max(300, "Navigation link is too long")
      .refine(
        (value) =>
          isSafeHref(value) &&
          !value.startsWith("//") &&
          !/^mailto:/i.test(value),
        {
          message:
            "Navigation link must be a relative /path or https:// / http:// URL",
        },
      ),
  })
  .strict();

export type ThemeNavLink = z.infer<typeof themeNavLinkSchema>;

export const siteThemeConfigSchema = z
  .object({
    themeId: z.enum(THEME_IDS).default("editorial"),
    accentColor: z
      .string()
      .trim()
      .regex(HEX_COLOR_PATTERN, "Accent color must be a 6-digit hex color")
      .default("#18181b"),
    backgroundTint: z.enum(BACKGROUND_TINTS).default("default"),
    fontPairing: z.enum(FONT_PAIRINGS).default("editorial-serif"),
    homepageLayout: z.enum(HOMEPAGE_LAYOUTS).default("list"),
    logoUrl: z
      .string()
      .trim()
      .max(2048)
      .refine((value) => value === "" || isSafeImageSrc(value), {
        message: "Logo URL must use https://, http://, or a relative path",
      })
      .nullable()
      .default(null),
    logoAlt: z.string().trim().max(120).default(""),
    navLinks: z
      .array(themeNavLinkSchema)
      .max(6, "Maximum 6 custom navigation links")
      .default([]),
    showTagline: z.boolean().default(true),
    showCoverImages: z.boolean().default(true),
    showReadingTime: z.boolean().default(true),
  })
  .strict();

export type SiteThemeConfig = z.infer<typeof siteThemeConfigSchema>;

export interface ThemePresetDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  description: string;
  defaults: Pick<
    SiteThemeConfig,
    "fontPairing" | "backgroundTint" | "homepageLayout"
  >;
}

export const THEME_PRESETS: Record<ThemeId, ThemePresetDefinition> = {
  editorial: {
    id: "editorial",
    name: "Editorial",
    tagline: "Refined serif essays",
    description:
      "Warm paper surface, serif display headings, narrow reading column, and hairline dividers built for long-form writing.",
    defaults: {
      fontPairing: "editorial-serif",
      backgroundTint: "warm",
      homepageLayout: "featured-list",
    },
  },
  minimal: {
    id: "minimal",
    name: "Minimal",
    tagline: "Calm monochrome index",
    description:
      "Crisp sans-serif typography, tight scannable date-and-title rows, and zero visual clutter.",
    defaults: {
      fontPairing: "system-sans",
      backgroundTint: "default",
      homepageLayout: "list",
    },
  },
  magazine: {
    id: "magazine",
    name: "Magazine",
    tagline: "Bold multi-column publication",
    description:
      "Strong masthead, full-width lead story hero, and a responsive two-column card grid for multi-author teams.",
    defaults: {
      fontPairing: "classic-mixed",
      backgroundTint: "cool",
      homepageLayout: "grid",
    },
  },
};

export const DEFAULT_THEME_CONFIG: SiteThemeConfig = {
  themeId: "editorial",
  accentColor: "#18181b",
  backgroundTint: "default",
  fontPairing: "editorial-serif",
  homepageLayout: "list",
  logoUrl: null,
  logoAlt: "",
  navLinks: [],
  showTagline: true,
  showCoverImages: true,
  showReadingTime: true,
};

/**
 * Safely normalizes persisted theme JSON from PostgreSQL, falling back to
 * defaults if absent or malformed so public pages never crash.
 */
export function resolveThemeConfig(
  raw: unknown,
  fallbackAccentColor?: string | null,
): SiteThemeConfig {
  const safeAccent =
    fallbackAccentColor && HEX_COLOR_PATTERN.test(fallbackAccentColor)
      ? fallbackAccentColor
      : DEFAULT_THEME_CONFIG.accentColor;

  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_THEME_CONFIG, accentColor: safeAccent };
  }
  const parsed = siteThemeConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return { ...DEFAULT_THEME_CONFIG, accentColor: safeAccent };
  }
  return parsed.data;
}

/**
 * Pure CSS font stacks (zero external font requests -> 0 CLS, fast LCP).
 */
export function getFontPairingStacks(pairing: FontPairing): {
  heading: string;
  body: string;
} {
  switch (pairing) {
    case "editorial-serif":
      return {
        heading:
          '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, Cambria, serif',
        body: 'Georgia, "Times New Roman", Times, serif',
      };
    case "classic-mixed":
      return {
        heading:
          '"Iowan Old Style", "Palatino Linotype", Georgia, serif',
        body: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      };
    case "modern-mono":
      return {
        heading:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        body: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      };
    case "system-sans":
    default:
      return {
        heading:
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        body: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      };
  }
}

export function getBackgroundTintClass(tint: BackgroundTint): string {
  switch (tint) {
    case "warm":
      return "bg-[#faf8f4] text-[#1c1917] dark:bg-[#161412] dark:text-[#f5f2ec]";
    case "paper":
      return "bg-[#f6f3ea] text-[#1f1d18] dark:bg-[#151411] dark:text-[#f1ede4]";
    case "cool":
      return "bg-[#f4f7fb] text-[#0f172a] dark:bg-[#0d121a] dark:text-[#e8eef7]";
    case "default":
    default:
      return "bg-background text-foreground";
  }
}
