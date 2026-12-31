"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

interface MembershipActionsProps {
  mode: "checkout" | "portal";
  label: string;
}

export function MembershipActions({ mode, label }: MembershipActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    const endpoint =
      mode === "checkout"
        ? "/api/public/memberships/checkout"
        : "/api/public/memberships/portal";

    try {
      const response = await fetch(endpoint, { method: "POST" });
      const data = (await response.json().catch(() => null)) as {
        url?: string;
        error?: string;
      } | null;

      if (!response.ok || !data?.url) {
        setError(data?.error ?? "Unable to start billing session right now.");
        return;
      }

      window.location.assign(data.url);
    } catch {
      setError("Network error contacting billing service.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant={mode === "checkout" ? "default" : "outline"}
        disabled={busy}
        onClick={() => void handleClick()}
      >
        {busy ? "Redirecting to Stripe..." : label}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
