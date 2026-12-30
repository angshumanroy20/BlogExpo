import { describe, expect, it } from "vitest";
import {
  createPostSchema,
  derivePostSlug,
  parseTagsInput,
  resolvePostTransition,
  syncPostTagsSchema,
  updatePostSchema,
} from "./validation";

describe("derivePostSlug", () => {
  it("normalizes titles and falls back to untitled", () => {
    expect(derivePostSlug("Faster, Simpler, Safer Blogs!")).toBe(
      "faster-simpler-safer-blogs",
    );
    expect(derivePostSlug("!!!")).toBe("untitled");
  });
});

describe("createPostSchema and updatePostSchema", () => {
  it("rejects mass-assignment fields like status, site_id, and authorId", () => {
    expect(
      createPostSchema.safeParse({
        title: "Hello",
        status: "published",
      }).success,
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        title: "Hello",
        site_id: "11111111-1111-4111-8111-111111111111",
      }).success,
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        title: "Hello",
        authorId: "attacker",
      }).success,
    ).toBe(false);
  });

  it("rejects empty update patches and invalid cover URLs", () => {
    expect(updatePostSchema.safeParse({}).success).toBe(false);
    expect(
      updatePostSchema.safeParse({
        coverImageUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      updatePostSchema.safeParse({
        title: "Updated",
        expectedUpdatedAt: "2026-12-30T12:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});

describe("resolvePostTransition", () => {
  it("enforces valid status transitions", () => {
    expect(resolvePostTransition("draft", "submit_review")).toBe("in_review");
    expect(resolvePostTransition("draft", "schedule")).toBe("scheduled");
    expect(resolvePostTransition("in_review", "schedule")).toBe("scheduled");
    expect(resolvePostTransition("scheduled", "publish")).toBe("published");
    expect(resolvePostTransition("in_review", "publish")).toBe("published");
    expect(resolvePostTransition("draft", "publish")).toBe("published");
    expect(resolvePostTransition("published", "unpublish")).toBe("draft");
    expect(resolvePostTransition("scheduled", "unpublish")).toBe("draft");
    expect(resolvePostTransition("published", "archive")).toBe("archived");
    expect(resolvePostTransition("archived", "restore_draft")).toBe("draft");

    expect(resolvePostTransition("published", "submit_review")).toBeNull();
    expect(resolvePostTransition("published", "schedule")).toBeNull();
    expect(resolvePostTransition("published", "publish")).toBeNull();
    expect(resolvePostTransition("draft", "unpublish")).toBeNull();
    expect(resolvePostTransition("archived", "archive")).toBeNull();
  });
});

describe("parseTagsInput and syncPostTagsSchema", () => {
  it("deduplicates tags by slug and trims whitespace", () => {
    expect(parseTagsInput("Next.js, next-js, Postgres, , Speed")).toEqual([
      "Next.js",
      "Postgres",
      "Speed",
    ]);
    expect(syncPostTagsSchema.safeParse({ tags: ["Next.js", "DB"] }).success).toBe(
      true,
    );
    expect(syncPostTagsSchema.safeParse({ tags: [""] }).success).toBe(false);
  });
});
