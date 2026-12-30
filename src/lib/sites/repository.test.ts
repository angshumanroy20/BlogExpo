import { describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import {
  type AppDb,
  deleteSiteWithConfirmation,
  requireSiteContext,
} from "./repository";

function makeSelectDb(rows: unknown[]): AppDb {
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => rows),
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(async () => []),
    })),
  } as unknown as AppDb;
}

describe("requireSiteContext", () => {
  it("throws 401 when userId is missing", async () => {
    const db = makeSelectDb([]);
    await expect(
      requireSiteContext(db, "site-a", null),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("throws 403 for cross-tenant access (no membership row for requested site_id)", async () => {
    const db = makeSelectDb([]);
    await expect(
      requireSiteContext(db, "site-b", "user-from-site-a"),
    ).rejects.toThrowError(AuthorizationError);
    await expect(
      requireSiteContext(db, "site-b", "user-from-site-a"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("returns verified context when membership exists", async () => {
    const db = makeSelectDb([
      { siteId: "site-a", userId: "user-1", role: "editor" },
    ]);
    await expect(requireSiteContext(db, "site-a", "user-1")).resolves.toEqual({
      siteId: "site-a",
      userId: "user-1",
      role: "editor",
    });
  });
});

describe("deleteSiteWithConfirmation", () => {
  it("denies non-owner callers before deleting", async () => {
    const db = makeSelectDb([
      { siteId: "site-a", userId: "admin-1", role: "admin" },
    ]);
    await expect(
      deleteSiteWithConfirmation(db, "site-a", "admin-1", "my-site"),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("rejects mismatched confirmation slug", async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => [
              { siteId: "site-a", userId: "owner-1", role: "owner" },
            ]),
          })),
        })),
      })
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => [{ id: "site-a", slug: "real-slug" }]),
          })),
        })),
      });
    const db = {
      select,
      delete: vi.fn(() => ({ where: vi.fn(async () => []) })),
    } as unknown as AppDb;

    await expect(
      deleteSiteWithConfirmation(db, "site-a", "owner-1", "wrong-slug"),
    ).rejects.toMatchObject({ status: 400 });
    expect(db.delete).not.toHaveBeenCalled();
  });
});
