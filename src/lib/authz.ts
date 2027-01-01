import type { SiteRole } from "./permissions";

export type SiteAction =
  | "site:read_private"
  | "site:update_settings"
  | "site:delete"
  | "site:transfer_ownership"
  | "site:view_audit_log"
  | "member:list"
  | "member:invite"
  | "member:update_role"
  | "member:remove"
  | "post:read_drafts"
  | "post:create"
  | "post:update"
  | "post:delete"
  | "post:submit_review"
  | "post:publish"
  | "post:archive"
  | "taxonomy:manage"
  | "media:upload"
  | "media:delete"
  | "ai:use";

export interface AuthContext {
  userId: string;
  siteId: string;
  role: SiteRole;
}

export interface PermissionResource {
  ownerUserId?: string;
  targetRole?: SiteRole;
  isUsed?: boolean;
  isDraft?: boolean;
}

export class AuthorizationError extends Error {
  public readonly status: 401 | 403;

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.name = "AuthorizationError";
    this.status = status;
  }
}

export function canManageTargetRole(
  actorRole: SiteRole,
  targetRole: SiteRole,
): boolean {
  if (actorRole === "owner") {
    return targetRole !== "owner";
  }
  if (actorRole === "admin") {
    return targetRole === "editor" || targetRole === "author";
  }
  return false;
}

export function hasSitePermission(
  ctx: AuthContext,
  action: SiteAction,
  resource: PermissionResource = {},
): boolean {
  const { role, userId } = ctx;
  const isOwnerOfResource =
    resource.ownerUserId !== undefined && resource.ownerUserId === userId;

  switch (action) {
    case "site:read_private":
    case "member:list":
    case "post:create":
    case "media:upload":
    case "ai:use":
      return true;

    case "site:update_settings":
    case "site:view_audit_log":
      return role === "owner" || role === "admin";

    case "site:delete":
    case "site:transfer_ownership":
      return role === "owner";

    case "member:invite":
    case "member:update_role":
    case "member:remove":
      if (resource.targetRole === undefined) {
        return role === "owner" || role === "admin";
      }
      return canManageTargetRole(role, resource.targetRole);

    case "post:read_drafts":
      if (role === "owner" || role === "admin" || role === "editor") {
        return true;
      }
      return isOwnerOfResource;

    case "post:update":
    case "post:delete":
      if (role === "owner" || role === "admin" || role === "editor") {
        return true;
      }
      return isOwnerOfResource && resource.isDraft === true;

    case "post:submit_review":
      if (role === "owner" || role === "admin" || role === "editor") {
        return true;
      }
      return isOwnerOfResource;

    case "post:publish":
    case "post:archive":
    case "taxonomy:manage":
      return role === "owner" || role === "admin" || role === "editor";

    case "media:delete":
      if (role === "owner" || role === "admin" || role === "editor") {
        return true;
      }
      return isOwnerOfResource && resource.isUsed === false;

    default:
      return false;
  }
}

export function requireAuthenticated(
  userId: string | null | undefined,
): string {
  if (!userId) {
    throw new AuthorizationError(401, "Authentication required");
  }
  return userId;
}

export function requirePermission(
  ctx: AuthContext | null | undefined,
  action: SiteAction,
  resource: PermissionResource = {},
): AuthContext {
  if (!ctx) {
    throw new AuthorizationError(401, "Authentication required");
  }
  if (!hasSitePermission(ctx, action, resource)) {
    throw new AuthorizationError(403, "Forbidden");
  }
  return ctx;
}
