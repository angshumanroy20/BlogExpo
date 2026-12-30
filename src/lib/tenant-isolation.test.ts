import { describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { EMPTY_TIPTAP_DOC } from "@/lib/posts/content";
import {
  createSitePost,
  deleteSitePost,
  getSitePostById,
  listSitePosts,
  transitionSitePostStatus,
  updateSitePost,
} from "@/lib/posts/repository";
import {
  acceptSiteInvitation,
  type AppDb,
  cancelSiteInvitation,
  createSiteInvitation,
  deleteSiteWithConfirmation,
  getSiteDetailsForMember,
  listPendingSiteInvitations,
  listSiteAuditLogs,
  listSiteMembers,
  removeSiteMember,
  updateSiteMemberRole,
  updateSiteSettings,
} from "@/lib/sites/repository";

const SITE_A = "11111111-1111-4111-8111-111111111111";
const SITE_B = "22222222-2222-4222-8222-222222222222";
const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const POST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MEMBER_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INVITE_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

/**
 * Simulates a database where USER_A is strictly an owner of SITE_A
 * and holds zero membership rows in SITE_B. Any tenant-scoped lookup for
 * SITE_B returns zero rows, so every guarded repository function must fail
 * closed with AuthorizationError(403) and never mutate data.
 */
function makeCrossTenantDb(): {
  db: AppDb;
  mutations: ReturnType<typeof vi.fn>;
} {
  const mutations = vi.fn();

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(async () => []),
            limit: vi.fn(async () => []),
          })),
        })),
        leftJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(async () => []),
            limit: vi.fn(async () => []),
          })),
        })),
        where: vi.fn(() => ({
          orderBy: vi.fn(async () => []),
          limit: vi.fn(async () => []),
        })),
      })),
    })),
    insert: vi.fn(() => {
      mutations("insert");
      return { values: vi.fn(() => ({ returning: vi.fn(async () => []) })) };
    }),
    update: vi.fn(() => {
      mutations("update");
      return {
        set: vi.fn(() => ({
          where: vi.fn(() => ({ returning: vi.fn(async () => []) })),
        })),
      };
    }),
    delete: vi.fn(() => {
      mutations("delete");
      return { where: vi.fn(async () => []) };
    }),
    transaction: vi.fn(async (fn: (tx: AppDb) => Promise<unknown>) => fn(db)),
  } as unknown as AppDb;

  return { db, mutations };
}

function makeInvitationLookupDb(invitationRow: {
  id: string;
  siteId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date;
}): AppDb {
  const insertValues = vi.fn(() => ({
    onConflictDoNothing: vi.fn(async () => []),
  }));
  const updateWhere = vi.fn(async () => []);

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => [invitationRow]),
        })),
      })),
    })),
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: updateWhere })),
    })),
    transaction: vi.fn(async (fn: (tx: AppDb) => Promise<unknown>) => fn(db)),
  } as unknown as AppDb;

  return db;
}

describe("cross-tenant isolation (User A owning Site A cannot touch Site B)", () => {
  it("blocks reading and mutating Site B settings, deletion, members, invitations, and audit logs", async () => {
    const { db, mutations } = makeCrossTenantDb();

    const calls = [
      () => getSiteDetailsForMember(db, SITE_B, USER_A),
      () => updateSiteSettings(db, SITE_B, USER_A, { name: "Hijacked" }),
      () => deleteSiteWithConfirmation(db, SITE_B, USER_A, "site-b"),
      () => listSiteMembers(db, SITE_B, USER_A),
      () => updateSiteMemberRole(db, SITE_B, USER_A, MEMBER_B, "editor"),
      () => removeSiteMember(db, SITE_B, USER_A, MEMBER_B),
      () =>
        createSiteInvitation(db, SITE_B, USER_A, "attacker@example.test", "author"),
      () => listPendingSiteInvitations(db, SITE_B, USER_A),
      () => cancelSiteInvitation(db, SITE_B, USER_A, INVITE_B),
      () => listSiteAuditLogs(db, SITE_B, USER_A),
    ];

    for (const run of calls) {
      await expect(run()).rejects.toThrowError(AuthorizationError);
      await expect(run()).rejects.toMatchObject({ status: 403 });
    }
    expect(mutations).not.toHaveBeenCalled();
  });

  it("blocks listing, reading, creating, editing, publishing, and deleting Site B posts", async () => {
    const { db, mutations } = makeCrossTenantDb();

    const calls = [
      () => listSitePosts(db, SITE_B, USER_A),
      () => getSitePostById(db, SITE_B, USER_A, POST_B),
      () =>
        createSitePost(db, SITE_B, USER_A, {
          title: "Injected",
          contentJson: EMPTY_TIPTAP_DOC,
        }),
      () => updateSitePost(db, SITE_B, USER_A, POST_B, { title: "Tampered" }),
      () => transitionSitePostStatus(db, SITE_B, USER_A, POST_B, "publish"),
      () => deleteSitePost(db, SITE_B, USER_A, POST_B),
    ];

    for (const run of calls) {
      await expect(run()).rejects.toThrowError(AuthorizationError);
      await expect(run()).rejects.toMatchObject({ status: 403 });
    }
    expect(mutations).not.toHaveBeenCalled();
  });
});

describe("invitation acceptance security", () => {
  const futureDate = new Date("2027-01-10T00:00:00.000Z");
  const now = new Date("2026-12-30T12:00:00.000Z");

  it("rejects accepting an invitation belonging to a different email", async () => {
    const db = makeInvitationLookupDb({
      id: INVITE_B,
      siteId: SITE_B,
      email: "teammate@example.test",
      role: "editor",
      status: "pending",
      expiresAt: futureDate,
    });

    await expect(
      acceptSiteInvitation(db, INVITE_B, USER_A, "other@example.test", now),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects expired or already-accepted invitations", async () => {
    const expiredDb = makeInvitationLookupDb({
      id: INVITE_B,
      siteId: SITE_B,
      email: "teammate@example.test",
      role: "editor",
      status: "pending",
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
    });
    await expect(
      acceptSiteInvitation(
        expiredDb,
        INVITE_B,
        USER_A,
        "teammate@example.test",
        now,
      ),
    ).rejects.toMatchObject({ status: 400 });

    const usedDb = makeInvitationLookupDb({
      id: INVITE_B,
      siteId: SITE_B,
      email: "teammate@example.test",
      role: "editor",
      status: "accepted",
      expiresAt: futureDate,
    });
    await expect(
      acceptSiteInvitation(
        usedDb,
        INVITE_B,
        USER_A,
        "teammate@example.test",
        now,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("accepts a valid pending invitation when email matches", async () => {
    const db = makeInvitationLookupDb({
      id: INVITE_B,
      siteId: SITE_A,
      email: "Teammate@Example.Test",
      role: "editor",
      status: "pending",
      expiresAt: futureDate,
    });

    await expect(
      acceptSiteInvitation(db, INVITE_B, USER_A, "teammate@example.test", now),
    ).resolves.toEqual({
      siteId: SITE_A,
      role: "editor",
    });
  });
});
