"use client";

import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function SubscribeForm() {
  const idPrefix = useId();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/public/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          ...(name.trim() ? { name: name.trim() } : {}),
          website,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          kind: "error",
          message: payload?.error ?? "Unable to subscribe right now.",
        });
        return;
      }

      setEmail("");
      setName("");
      setWebsite("");
      setFeedback({
        kind: "success",
        message:
          payload?.message ??
          "Check your email for a link to confirm your subscription.",
      });
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error while subscribing.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-border bg-card p-6"
    >
      {/* Honeypot anti-spam input */}
      <div aria-hidden="true" className="sr-only">
        <label htmlFor={`${idPrefix}-website`}>Website</label>
        <input
          id={`${idPrefix}-website`}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-email`}>Email address</Label>
        <Input
          id={`${idPrefix}-email`}
          name="email"
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name (optional)</Label>
        <Input
          id={`${idPrefix}-name`}
          name="name"
          type="text"
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Your name"
        />
      </div>

      {feedback ? (
        <p
          role="status"
          className={
            feedback.kind === "error"
              ? "text-sm text-destructive"
              : "text-sm text-emerald-700 dark:text-emerald-400"
          }
        >
          {feedback.message}
        </p>
      ) : null}

      <Button type="submit" disabled={submitting} size="sm">
        {submitting ? "Sending confirmation..." : "Subscribe by email"}
      </Button>
    </form>
  );
}
