"use client";

import { useState } from "react";
import {
  type ClientMediaItem,
  MediaLibrary,
} from "@/components/media/media-library";
import { renderThemeHome } from "@/components/public/theme-registry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicPostCard, PublicTaxonomyItem } from "@/lib/public/queries";
import {
  BACKGROUND_TINTS,
  FONT_PAIRINGS,
  getBackgroundTintClass,
  getFontPairingStacks,
  HOMEPAGE_LAYOUTS,
  type SiteThemeConfig,
  siteThemeConfigSchema,
  THEME_IDS,
  THEME_PRESETS,
  type ThemeId,
} from "@/lib/themes/contract";

interface ThemeCustomizerProps {
  siteId: string;
  siteName: string;
  siteSlug: string;
  siteTagline: string | null;
  initialConfig: SiteThemeConfig;
  canEdit: boolean;
  s3Configured: boolean;
  samplePosts: PublicPostCard[];
  sampleCategories: PublicTaxonomyItem[];
  sampleTags: PublicTaxonomyItem[];
}

export function ThemeCustomizer({
  siteId,
  siteName,
  siteSlug,
  siteTagline,
  initialConfig,
  canEdit,
  s3Configured,
  samplePosts,
  sampleCategories,
  sampleTags,
}: ThemeCustomizerProps) {
  const [config, setConfig] = useState<SiteThemeConfig>(initialConfig);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [newNavLabel, setNewNavLabel] = useState("");
  const [newNavHref, setNewNavHref] = useState("");
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function selectThemePreset(themeId: ThemeId) {
    const preset = THEME_PRESETS[themeId];
    setConfig((prev) => ({
      ...prev,
      themeId,
      fontPairing: preset.defaults.fontPairing,
      backgroundTint: preset.defaults.backgroundTint,
      homepageLayout: preset.defaults.homepageLayout,
    }));
    setStatus(null);
  }

  function addNavLink() {
    setError(null);
    const label = newNavLabel.trim();
    const href = newNavHref.trim();
    if (!label || !href) {
      setError("Provide both label and link for a navigation item.");
      return;
    }
    if (config.navLinks.length >= 6) {
      setError("Maximum 6 custom navigation links.");
      return;
    }
    const candidate = {
      ...config,
      navLinks: [...config.navLinks, { label, href }],
    };
    const parsed = siteThemeConfigSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid navigation link");
      return;
    }
    setConfig(parsed.data);
    setNewNavLabel("");
    setNewNavHref("");
  }

  async function handleSave() {
    setError(null);
    setStatus(null);
    const parsed = siteThemeConfigSchema.safeParse(config);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check theme settings");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/theme`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json()) as {
        themeConfig?: SiteThemeConfig;
        error?: string;
      };
      if (!response.ok || !body.themeConfig) {
        setError(body.error ?? "Unable to save theme settings");
        return;
      }
      setConfig(body.themeConfig);
      setStatus("Saved & published to your public site.");
    } catch {
      setError("Unable to save theme right now.");
    } finally {
      setSaving(false);
    }
  }

  const fonts = getFontPairingStacks(config.fontPairing);
  const tintClass = getBackgroundTintClass(config.backgroundTint);

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <section
        aria-label="Theme customization controls"
        className="space-y-6 rounded-xl border border-border bg-card p-5"
      >
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}
        {status ? (
          <p role="status" className="rounded-md bg-muted px-3 py-2 text-xs">
            {status}
          </p>
        ) : null}

        <div className="space-y-2">
          <Label>Theme preset</Label>
          <div className="space-y-2">
            {THEME_IDS.map((id) => {
              const preset = THEME_PRESETS[id];
              const active = config.themeId === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => selectThemePreset(id)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    active
                      ? "border-foreground bg-muted/60"
                      : "border-border hover:bg-muted/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{preset.name}</span>
                    {active ? (
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="theme-logo-url">Logo URL</Label>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!canEdit}
              onClick={() => setLogoPickerOpen(true)}
            >
              Library
            </Button>
          </div>
          <Input
            id="theme-logo-url"
            value={config.logoUrl ?? ""}
            disabled={!canEdit}
            placeholder="https://..."
            onChange={(event) =>
              setConfig((prev) => ({
                ...prev,
                logoUrl: event.target.value || null,
              }))
            }
          />
          <Input
            aria-label="Logo alt text"
            value={config.logoAlt}
            disabled={!canEdit}
            placeholder="Logo alt text"
            onChange={(event) =>
              setConfig((prev) => ({ ...prev, logoAlt: event.target.value }))
            }
          />
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="theme-accent-color">Accent color</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick accent color"
                disabled={!canEdit}
                value={config.accentColor}
                onChange={(event) =>
                  setConfig((prev) => ({
                    ...prev,
                    accentColor: event.target.value,
                  }))
                }
                className="h-9 w-12 cursor-pointer rounded border border-input bg-transparent"
              />
              <Input
                id="theme-accent-color"
                value={config.accentColor}
                disabled={!canEdit}
                onChange={(event) =>
                  setConfig((prev) => ({
                    ...prev,
                    accentColor: event.target.value,
                  }))
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="theme-bg-tint">Background surface</Label>
            <select
              id="theme-bg-tint"
              disabled={!canEdit}
              value={config.backgroundTint}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  backgroundTint: event.target
                    .value as SiteThemeConfig["backgroundTint"],
                }))
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {BACKGROUND_TINTS.map((tint) => (
                <option key={tint} value={tint}>
                  {tint}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="theme-font-pairing">Font pairing</Label>
            <select
              id="theme-font-pairing"
              disabled={!canEdit}
              value={config.fontPairing}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  fontPairing: event.target
                    .value as SiteThemeConfig["fontPairing"],
                }))
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {FONT_PAIRINGS.map((pairing) => (
                <option key={pairing} value={pairing}>
                  {pairing}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="theme-layout">Homepage layout</Label>
            <select
              id="theme-layout"
              disabled={!canEdit}
              value={config.homepageLayout}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  homepageLayout: event.target
                    .value as SiteThemeConfig["homepageLayout"],
                }))
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {HOMEPAGE_LAYOUTS.map((layout) => (
                <option key={layout} value={layout}>
                  {layout}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-4">
          <Label>Navigation links (max 6)</Label>
          {config.navLinks.length > 0 ? (
            <ul className="space-y-1.5">
              {config.navLinks.map((item, idx) => (
                <li
                  key={`${item.href}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate">
                    <strong>{item.label}</strong> · {item.href}
                  </span>
                  {canEdit ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          navLinks: prev.navLinks.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      Remove
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {canEdit ? (
            <div className="grid gap-1.5">
              <Input
                placeholder="Label (e.g. Newsletter)"
                value={newNavLabel}
                onChange={(event) => setNewNavLabel(event.target.value)}
              />
              <Input
                placeholder="/about or https://..."
                value={newNavHref}
                onChange={(event) => setNewNavHref(event.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={addNavLink}
              >
                Add link
              </Button>
            </div>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-border pt-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={config.showTagline}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  showTagline: event.target.checked,
                }))
              }
            />
            <span>Show site tagline</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={config.showCoverImages}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  showCoverImages: event.target.checked,
                }))
              }
            />
            <span>Show cover images</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={config.showReadingTime}
              onChange={(event) =>
                setConfig((prev) => ({
                  ...prev,
                  showReadingTime: event.target.checked,
                }))
              }
            />
            <span>Show reading time</span>
          </label>
        </div>

        {canEdit ? (
          <Button
            type="button"
            className="w-full"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? "Saving theme..." : "Save theme"}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            Only Owners and Admins can update theme settings.
          </p>
        )}
      </section>

      <section aria-label="Live theme preview" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Live preview</span>
          <div className="flex gap-1">
            <Button
              type="button"
              size="xs"
              variant={viewport === "desktop" ? "default" : "outline"}
              onClick={() => setViewport("desktop")}
            >
              Desktop
            </Button>
            <Button
              type="button"
              size="xs"
              variant={viewport === "mobile" ? "default" : "outline"}
              onClick={() => setViewport("mobile")}
            >
              Mobile
            </Button>
          </div>
        </div>

        <div
          className={`mx-auto overflow-hidden rounded-xl border border-border shadow-xs transition-all ${
            viewport === "mobile" ? "max-w-[390px]" : "w-full"
          } ${tintClass}`}
          style={{ fontFamily: fonts.body }}
        >
          <div
            className="h-1 w-full"
            style={{ backgroundColor: config.accentColor }}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex items-center gap-2.5">
              {config.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={config.logoUrl}
                  alt={config.logoAlt || siteName}
                  width={28}
                  height={28}
                  className="h-7 w-7 rounded border border-border object-cover"
                />
              ) : null}
              <span
                className="text-sm font-semibold"
                style={{ fontFamily: fonts.heading }}
              >
                {siteName}
              </span>
            </div>
            <div className="flex flex-wrap gap-3 text-xs opacity-75">
              <span>Home</span>
              {config.navLinks.map((link, idx) => (
                <span key={`${link.href}-${idx}`}>{link.label}</span>
              ))}
              <span>RSS</span>
            </div>
          </div>
          <div className="p-6">
            {renderThemeHome({
              site: {
                name: siteName,
                slug: siteSlug,
                tagline: siteTagline,
              },
              posts: samplePosts,
              categories: sampleCategories,
              tags: sampleTags,
              page: 1,
              totalPages: 1,
              config,
              previewMode: true,
            })}
          </div>
        </div>
      </section>

      {logoPickerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose logo from media library"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="text-base font-semibold">Select logo image</h2>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setLogoPickerOpen(false)}
              >
                Close
              </Button>
            </div>
            <MediaLibrary
              siteId={siteId}
              s3Configured={s3Configured}
              compact
              onSelect={(item: ClientMediaItem) => {
                setConfig((prev) => ({
                  ...prev,
                  logoUrl: item.url,
                  logoAlt: item.altText || siteName,
                }));
                setLogoPickerOpen(false);
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
