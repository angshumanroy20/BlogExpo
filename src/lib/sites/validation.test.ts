import { describe, expect, it } from "vitest";
import {
  createSiteSchema,
  deleteSiteSchema,
  inviteMemberSchema,
  normalizeSlug,
  signUpSchema,
  siteSlugSchema,
  updateMemberRoleSchema,
  updateSiteSettingsSchema,
} from "./validation";

describe("normalizeSlug", () => {
  it("lowercases, strips symbols, and collapses hyphens", () => {
    expect(normalizeSlug("  Notes on Craft!  ")).toBe("notes-on-craft");
    expect(normalizeSlug("My---Blog___2026")).toBe("my-blog-2026");
  });
});

describe("siteSlugSchema", () => {
  it("accepts valid subdomain slugs", () => {
    expect(siteSlugSchema.parse("my-blog")).toBe("my-blog");
    expect(siteSlugSchema.parse("studio42")).toBe("studio42");
  });

  it("rejects reserved slugs, consecutive hyphens, and invalid characters", () => {
    expect(siteSlugSchema.safeParse("admin").success).toBe(false);
    expect(siteSlugSchema.safeParse("blogexpo").success).toBe(false);
    expect(siteSlugSchema.safeParse("ab").success).toBe(false);
    expect(siteSlugSchema.safeParse("my--blog").success).toBe(false);
    expect(siteSlugSchema.safeParse("-leading").success).toBe(false);
    expect(siteSlugSchema.safeParse("bad_slug").success).toBe(false);
  });
});

describe("createSiteSchema", () => {
  it("accepts valid input and rejects unexpected fields (mass assignment)", () => {
    expect(
      createSiteSchema.parse({ name: "My Site", slug: "my-site" }),
    ).toEqual({ name: "My Site", slug: "my-site" });

    expect(
      createSiteSchema.safeParse({
        name: "My Site",
        slug: "my-site",
        role: "owner",
      }).success,
    ).toBe(false);

    expect(
      createSiteSchema.safeParse({
        name: "My Site",
        slug: "my-site",
        site_id: "00000000-0000-4000-8000-000000000000",
      }).success,
    ).toBe(false);
  });
});

describe("updateSiteSettingsSchema", () => {
  it("accepts valid partial settings and rejects empty or invalid hex", () => {
    expect(
      updateSiteSettingsSchema.parse({ accentColor: "#2563eb" }),
    ).toEqual({ accentColor: "#2563eb" });

    expect(updateSiteSettingsSchema.safeParse({}).success).toBe(false);
    expect(
      updateSiteSettingsSchema.safeParse({ accentColor: "red" }).success,
    ).toBe(false);
  });
});

describe("member & invitation schemas", () => {
  it("rejects inviting or assigning the owner role directly", () => {
    expect(
      inviteMemberSchema.safeParse({
        email: "writer@example.com",
        role: "owner",
      }).success,
    ).toBe(false);

    expect(updateMemberRoleSchema.safeParse({ role: "owner" }).success).toBe(
      false,
    );

    expect(
      inviteMemberSchema.parse({
        email: "writer@example.com",
        role: "editor",
      }),
    ).toEqual({ email: "writer@example.com", role: "editor" });
  });
});

describe("deleteSiteSchema and signUpSchema", () => {
  it("enforces non-empty slug confirmation and strong minimum password length", () => {
    expect(deleteSiteSchema.safeParse({ confirmSlug: "" }).success).toBe(false);
    expect(
      signUpSchema.safeParse({
        name: "Angshuman",
        email: "user@example.com",
        password: "short",
      }).success,
    ).toBe(false);
    expect(
      signUpSchema.safeParse({
        name: "Angshuman",
        email: "user@example.com",
        password: "long-enough-password",
      }).success,
    ).toBe(true);
  });
});
