"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function AcceptInvitationCard({
  invitationId,
}: {
  invitationId: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleAccept() {
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/invitations/${invitationId}/accept`, {
        method: "POST",
      });
      const body = (await response.json()) as {
        siteId?: string;
        error?: string;
      };
      if (!response.ok || !body.siteId) {
        setError(body.error ?? "Unable to accept invitation");
        return;
      }
      router.push(`/dashboard/sites/${body.siteId}`);
      router.refresh();
    } catch {
      setError("Unable to accept invitation right now.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Accept site invitation</CardTitle>
        <CardDescription>
          Confirm to join this BlogExpo site with the invited role. Your signed-in
          email must match the invitation email.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        <Button type="button" className="w-full" disabled={pending} onClick={handleAccept}>
          {pending ? "Joining..." : "Accept invitation"}
        </Button>
      </CardContent>
    </Card>
  );
}
