"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

interface MembershipActionsProps {
  mode: "checkout" | "cancel";
  label: string;
}

export function MembershipActions({ mode, label }: MembershipActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const endpoint =
      mode === "checkout"
        ? "/api/public/memberships/checkout"
        : "/api/public/memberships/cancel";

    try {
      const response = await fetch(endpoint, { method: "POST" });
      const data = (await response.json().catch(() => null)) as {
        url?: string;
        cancelAtPeriodEnd?: boolean;
        error?: string;
      } | null;

      if (!response.ok) {
        setError(data?.error ?? "Unable to process billing request right now.");
        return;
      }

      if (mode === "checkout") {
        if (!data?.url) {
          setError("Missing Razorpay checkout URL.");
          return;
        }
        window.location.assign(data.url);
        return;
      }

      setNotice("Your membership will cancel at the end of the billing cycle.");
      router.refresh();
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
        {busy
          ? mode === "checkout"
            ? "Opening Razorpay..."
            : "Canceling..."
          : label}
      </Button>
      {notice ? (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
