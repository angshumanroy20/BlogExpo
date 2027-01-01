import { describe, expect, it } from "vitest";
import {
  AuthorizationError,
  type AuthContext,
  canManageTargetRole,
  hasSitePermission,
  requireAuthenticated,
  requirePermission,
} from "./authz";

const makeCtx = (
  role: AuthContext["role"],
  userId = "user-1",
  siteId = "site-1",
): AuthContext => ({ userId, siteId, role });

describe("canManageTargetRole", () => {
  it("allows owner to manage admin, editor, and author but not owner", () => {
    expect(canManageTargetRole("owner", "admin")).toBe(true);
    expect(canManageTargetRole("owner", "editor")).toBe(true);
    expect(canManageTargetRole("owner", "author")).toBe(true);
    expect(canManageTargetRole("owner", "owner")).toBe(false);
  });

  it("allows admin to manage editor and author only", () => {
    expect(canManageTargetRole("admin", "editor")).toBe(true);
    expect(canManageTargetRole("admin", "author")).toBe(true);
    expect(canManageTargetRole("admin", "admin")).toBe(false);
    expect(canManageTargetRole("admin", "owner")).toBe(false);
  });

  it("denies editor and author from managing any role", () => {
    for (const actor of ["editor", "author"] as const) {
      for (const target of ["owner", "admin", "editor", "author"] as const) {
        expect(canManageTargetRole(actor, target)).toBe(false);
      }
    }
  });
});

describe("hasSitePermission matrix", () => {
  it("restricts site deletion and ownership transfer to owner", () => {
    expect(hasSitePermission(makeCtx("owner"), "site:delete")).toBe(true);
    expect(hasSitePermission(makeCtx("owner"), "site:transfer_ownership")).toBe(
      true,
    );
    for (const role of ["admin", "editor", "author"] as const) {
      expect(hasSitePermission(makeCtx(role), "site:delete")).toBe(false);
      expect(hasSitePermission(makeCtx(role), "site:transfer_ownership")).toBe(
        false,
      );
    }
  });

  it("restricts settings and audit logs to owner and admin", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(hasSitePermission(makeCtx(role), "site:update_settings")).toBe(
        true,
      );
      expect(hasSitePermission(makeCtx(role), "site:view_audit_log")).toBe(
        true,
      );
    }
    for (const role of ["editor", "author"] as const) {
      expect(hasSitePermission(makeCtx(role), "site:update_settings")).toBe(
        false,
      );
      expect(hasSitePermission(makeCtx(role), "site:view_audit_log")).toBe(
        false,
      );
    }
  });

  it("enforces member invite hierarchy", () => {
    expect(
      hasSitePermission(makeCtx("owner"), "member:invite", {
        targetRole: "admin",
      }),
    ).toBe(true);
    expect(
      hasSitePermission(makeCtx("admin"), "member:invite", {
        targetRole: "admin",
      }),
    ).toBe(false);
    expect(
      hasSitePermission(makeCtx("admin"), "member:invite", {
        targetRole: "editor",
      }),
    ).toBe(true);
    expect(
      hasSitePermission(makeCtx("owner"), "member:invite", {
        targetRole: "owner",
      }),
    ).toBe(false);
    expect(
      hasSitePermission(makeCtx("editor"), "member:invite", {
        targetRole: "author",
      }),
    ).toBe(false);
  });

  it("restricts publishing and taxonomy management to owner, admin, and editor", () => {
    for (const role of ["owner", "admin", "editor"] as const) {
      expect(hasSitePermission(makeCtx(role), "post:publish")).toBe(true);
      expect(hasSitePermission(makeCtx(role), "post:archive")).toBe(true);
      expect(hasSitePermission(makeCtx(role), "taxonomy:manage")).toBe(true);
    }
    expect(hasSitePermission(makeCtx("author"), "post:publish")).toBe(false);
    expect(hasSitePermission(makeCtx("author"), "post:archive")).toBe(false);
    expect(hasSitePermission(makeCtx("author"), "taxonomy:manage")).toBe(false);
  });

  it("allows ai:use for all verified site members", () => {
    for (const role of ["owner", "admin", "editor", "author"] as const) {
      expect(hasSitePermission(makeCtx(role), "ai:use")).toBe(true);
    }
  });

  it("restricts author to own drafts and own unused media", () => {
    const author = makeCtx("author", "user-1");

    expect(
      hasSitePermission(author, "post:read_drafts", { ownerUserId: "user-1" }),
    ).toBe(true);
    expect(
      hasSitePermission(author, "post:read_drafts", { ownerUserId: "user-2" }),
    ).toBe(false);
    expect(
      hasSitePermission(author, "post:update", {
        ownerUserId: "user-1",
        isDraft: true,
      }),
    ).toBe(true);
    expect(
      hasSitePermission(author, "post:update", {
        ownerUserId: "user-1",
        isDraft: false,
      }),
    ).toBe(false);
    expect(
      hasSitePermission(author, "media:delete", {
        ownerUserId: "user-1",
        isUsed: false,
      }),
    ).toBe(true);
    expect(
      hasSitePermission(author, "media:delete", {
        ownerUserId: "user-1",
        isUsed: true,
      }),
    ).toBe(false);
  });
});

describe("requireAuthenticated and requirePermission", () => {
  it("throws 401 when unauthenticated", () => {
    expect(() => requireAuthenticated(null)).toThrowError(AuthorizationError);
    try {
      requirePermission(null, "site:read_private");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthorizationError);
      expect((error as AuthorizationError).status).toBe(401);
    }
  });

  it("throws 403 when authenticated without permission", () => {
    try {
      requirePermission(makeCtx("author"), "site:delete");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthorizationError);
      expect((error as AuthorizationError).status).toBe(403);
    }
  });

  it("returns auth context when authorized", () => {
    const ctx = makeCtx("owner");
    expect(requirePermission(ctx, "site:delete")).toBe(ctx);
  });
});
