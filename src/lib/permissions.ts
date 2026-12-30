import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

/**
 * Shared RBAC statement definition aligned with SPEC.md section 2.
 * Safe for both server and client bundles (no DB or secret imports).
 */
export const statement = {
  ...defaultStatements,
  site: ["update", "delete", "transfer_ownership", "view_audit_log"],
  post: [
    "create",
    "read_all_drafts",
    "read_own_drafts",
    "update_own_draft",
    "update_any",
    "delete_own_draft",
    "delete_any",
    "submit_review",
    "publish",
    "archive",
  ],
  taxonomy: ["manage"],
  media: ["create", "delete_own_unused", "delete_any"],
} as const;

export const ac = createAccessControl(statement);

export const ownerRole = ac.newRole({
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  site: ["update", "delete", "transfer_ownership", "view_audit_log"],
  post: [
    "create",
    "read_all_drafts",
    "read_own_drafts",
    "update_own_draft",
    "update_any",
    "delete_own_draft",
    "delete_any",
    "submit_review",
    "publish",
    "archive",
  ],
  taxonomy: ["manage"],
  media: ["create", "delete_own_unused", "delete_any"],
});

export const adminRole = ac.newRole({
  organization: ["update"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  site: ["update", "view_audit_log"],
  post: [
    "create",
    "read_all_drafts",
    "read_own_drafts",
    "update_own_draft",
    "update_any",
    "delete_own_draft",
    "delete_any",
    "submit_review",
    "publish",
    "archive",
  ],
  taxonomy: ["manage"],
  media: ["create", "delete_own_unused", "delete_any"],
});

export const editorRole = ac.newRole({
  post: [
    "create",
    "read_all_drafts",
    "read_own_drafts",
    "update_own_draft",
    "update_any",
    "delete_own_draft",
    "delete_any",
    "submit_review",
    "publish",
    "archive",
  ],
  taxonomy: ["manage"],
  media: ["create", "delete_own_unused", "delete_any"],
});

export const authorRole = ac.newRole({
  post: [
    "create",
    "read_own_drafts",
    "update_own_draft",
    "delete_own_draft",
    "submit_review",
  ],
  media: ["create", "delete_own_unused"],
});

export const siteRoles = {
  owner: ownerRole,
  admin: adminRole,
  editor: editorRole,
  author: authorRole,
};

export type SiteRole = keyof typeof siteRoles;

export const SITE_ROLES: readonly SiteRole[] = [
  "owner",
  "admin",
  "editor",
  "author",
] as const;

export const ASSIGNABLE_NON_OWNER_ROLES = [
  "admin",
  "editor",
  "author",
] as const;

export type AssignableNonOwnerRole =
  (typeof ASSIGNABLE_NON_OWNER_ROLES)[number];

export function isSiteRole(value: string): value is SiteRole {
  return (SITE_ROLES as readonly string[]).includes(value);
}
