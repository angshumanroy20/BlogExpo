import { describe, expect, it } from "vitest";
import {
  detectCommentSpam,
  moderateCommentSchema,
  submitCommentSchema,
} from "./validation";

describe("comments validation & spam heuristics", () => {
  it("accepts a valid reader comment and rejects mass-assignment fields", () => {
    const valid = submitCommentSchema.safeParse({
      postSlug: "faster-blog-without-plugins",
      authorName: "Reader One",
      authorEmail: "reader@example.com",
      body: "Great breakdown of server rendering.",
      website: "",
      formLoadedAt: 1_700_000_000_000,
    });
    expect(valid.success).toBe(true);

    const massAssigned = submitCommentSchema.safeParse({
      postSlug: "faster-blog-without-plugins",
      authorName: "Attacker",
      body: "Trying to auto approve.",
      status: "approved",
      siteId: "11111111-1111-4111-8111-111111111111",
    });
    expect(massAssigned.success).toBe(false);
  });

  it("allows empty optional email and rejects malformed email or action", () => {
    expect(
      submitCommentSchema.safeParse({
        postSlug: "post-a",
        authorName: "Alex",
        authorEmail: "",
        body: "Nice read!",
      }).success,
    ).toBe(true);

    expect(
      submitCommentSchema.safeParse({
        postSlug: "post-a",
        authorName: "Alex",
        authorEmail: "not-an-email",
        body: "Nice read!",
      }).success,
    ).toBe(false);

    expect(moderateCommentSchema.safeParse({ action: "approve" }).success).toBe(
      true,
    );
    expect(moderateCommentSchema.safeParse({ action: "publish" }).success).toBe(
      false,
    );
  });

  it("flags honeypot, too-fast submissions, excess links, and spam patterns", () => {
    expect(
      detectCommentSpam({
        authorName: "Normal",
        body: "Looks good",
        website: "https://spam.example",
      }),
    ).toEqual({ isSpam: true, reason: "honeypot" });

    expect(
      detectCommentSpam({
        authorName: "Fast Bot",
        body: "Instant submit",
        formLoadedAt: 10_000,
        nowMs: 10_500,
      }),
    ).toEqual({ isSpam: true, reason: "too_fast" });

    expect(
      detectCommentSpam({
        authorName: "Link Dropper",
        body: "Visit https://a.test https://b.test and www.c.test now",
      }),
    ).toEqual({ isSpam: true, reason: "excess_links" });

    expect(
      detectCommentSpam({
        authorName: "Promo",
        body: "Check out this casino online deal!",
      }),
    ).toEqual({ isSpam: true, reason: "spam_pattern" });

    expect(
      detectCommentSpam({
        authorName: "Flood",
        body: "aaaaaaaaaaaaaaa",
      }),
    ).toEqual({ isSpam: true, reason: "spam_pattern" });

    expect(
      detectCommentSpam({
        authorName: "Maya",
        body: "Thanks for sharing https://nextjs.org/docs — super helpful.",
        formLoadedAt: 10_000,
        nowMs: 15_000,
      }),
    ).toEqual({ isSpam: false });
  });
});
