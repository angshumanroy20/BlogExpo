"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { canManageTargetRole } from "@/lib/authz";
import type { AssignableNonOwnerRole, SiteRole } from "@/lib/permissions";
import { inviteMemberSchema } from "@/lib/sites/validation";

interface MemberRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: SiteRole;
}

interface InvitationRow {
  id: string;
  email: string;
  role: string;
  status: string;
}

interface TeamManagerProps {
  siteId: string;
  actorRole: SiteRole;
  members: MemberRow[];
  invitations: InvitationRow[];
}

export function TeamManager({
  siteId,
  actorRole,
  members,
  invitations,
}: TeamManagerProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AssignableNonOwnerRole>("author");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const canInvite = actorRole === "owner" || actorRole === "admin";
  const assignableRoles: AssignableNonOwnerRole[] =
    actorRole === "owner"
      ? ["admin", "editor", "author"]
      : ["editor", "author"];

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    const parsed = inviteMemberSchema.safeParse({ email, role });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check invitation details");
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json()) as {
        inviteUrl?: string;
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "Unable to create invitation");
        return;
      }
      setEmail("");
      setMessage(
        body.inviteUrl
          ? `Invitation created. Share link: ${body.inviteUrl}`
          : "Invitation created.",
      );
      router.refresh();
    } catch {
      setError("Unable to create invitation right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleRoleChange(
    memberId: string,
    nextRole: AssignableNonOwnerRole,
  ) {
    setError(null);
    setMessage(null);
    const response = await fetch(`/api/sites/${siteId}/members/${memberId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    const body = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(body.error ?? "Unable to update role");
      return;
    }
    setMessage("Member role updated.");
    router.refresh();
  }

  async function handleRemove(memberId: string) {
    setError(null);
    setMessage(null);
    const response = await fetch(`/api/sites/${siteId}/members/${memberId}`, {
      method: "DELETE",
    });
    const body = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(body.error ?? "Unable to remove member");
      return;
    }
    router.refresh();
  }

  async function handleCancelInvitation(invitationId: string) {
    setError(null);
    setMessage(null);
    const response = await fetch(
      `/api/sites/${siteId}/invitations/${invitationId}`,
      { method: "DELETE" },
    );
    const body = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(body.error ?? "Unable to cancel invitation");
      return;
    }
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <CardDescription>
          Roles are scoped strictly to this site.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="break-all rounded-md bg-muted px-3 py-2 text-sm">
            {message}
          </p>
        ) : null}

        <ul className="divide-y divide-border rounded-md border border-border">
          {members.map((member) => {
            const manageable = canManageTargetRole(actorRole, member.role);
            return (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium">{member.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {member.email}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {manageable ? (
                    <select
                      aria-label={`Role for ${member.name}`}
                      value={member.role}
                      onChange={(event) =>
                        handleRoleChange(
                          member.id,
                          event.target.value as AssignableNonOwnerRole,
                        )
                      }
                      className="flex h-7 rounded-md border border-input bg-background px-2 text-xs capitalize outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {assignableRoles.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Badge variant="secondary" className="capitalize">
                      {member.role}
                    </Badge>
                  )}
                  {manageable ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemove(member.id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        {canInvite ? (
          <form onSubmit={handleInvite} className="space-y-3" noValidate>
            <h3 className="text-sm font-medium">Invite teammate</h3>
            <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="writer@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <select
                  id="invite-role"
                  value={role}
                  onChange={(event) =>
                    setRole(event.target.value as AssignableNonOwnerRole)
                  }
                  className="flex h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {assignableRoles.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" disabled={pending}>
                {pending ? "Inviting..." : "Invite"}
              </Button>
            </div>
          </form>
        ) : null}

        {canInvite && invitations.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Invitations</h3>
            <ul className="divide-y divide-border rounded-md border border-border">
              {invitations.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
                >
                  <span>{invitation.email}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="capitalize">
                      {invitation.role}
                    </Badge>
                    <span className="text-xs text-muted-foreground capitalize">
                      {invitation.status}
                    </span>
                    {invitation.status === "pending" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => handleCancelInvitation(invitation.id)}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
