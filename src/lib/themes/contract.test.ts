import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_CONFIG,
  getFontPairingStacks,
  resolveThemeConfig,
  siteThemeConfigSchema,
  THEME_IDS,
} from "./contract";

describe("siteThemeConfigSchema", () => {
  it("supports all 3 distinct themes and validates safe data-only configs", () => {
    expect(THEME_IDS).toEqual(["editorial", "minimal", "magazine"]);

    const parsed = siteThemeConfigSchema.parse({
      themeId: "magazine",
      accentColor: "#0f766e",
      backgroundTint: "cool",
      fontPairing: "classic-mixed",
      homepageLayout: "grid",
      logoUrl: "https://cdn.example.com/logo.webp",
      logoAlt: "My Publication",
      navLinks: [
        { label: "About", href: "/about" },
        { label: "Newsletter", href: "https://news.example.com" },
      ],
      showTagline: true,
      showCoverImages: true,
      showReadingTime: false,
    });
    expect(parsed.themeId).toBe("magazine");
    expect(parsed.navLinks).toHaveLength(2);
  });

  it("blocks unsafe URLs, invalid colors, >6 nav links, and arbitrary server-code fields", () => {
    expect(
      siteThemeConfigSchema.safeParse({
        ...DEFAULT_THEME_CONFIG,
        logoUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      siteThemeConfigSchema.safeParse({
        ...DEFAULT_THEME_CONFIG,
        navLinks: [{ label: "Bad", href: "javascript:alert(1)" }],
      }).success,
    ).toBe(false);

    expect(
      siteThemeConfigSchema.safeParse({
        ...DEFAULT_THEME_CONFIG,
        accentColor: "red; background:url(x)",
      }).success,
    ).toBe(false);

    expect(
      siteThemeConfigSchema.safeParse({
        ...DEFAULT_THEME_CONFIG,
        customHtml: "<script>alert(1)</script>",
      }).success,
    ).toBe(false);

    expect(
      siteThemeConfigSchema.safeParse({
        ...DEFAULT_THEME_CONFIG,
        navLinks: Array.from({ length: 7 }, (_, i) => ({
          label: `L${i}`,
          href: `/p${i}`,
        })),
      }).success,
    ).toBe(false);
  });

  it("falls back safely when persisted config is null or corrupted", () => {
    expect(resolveThemeConfig(null, "#14532d").accentColor).toBe("#14532d");
    expect(resolveThemeConfig({ themeId: "evil" }).themeId).toBe("editorial");
    expect(getFontPairingStacks("editorial-serif").heading).toContain("Georgia");
  });
});
