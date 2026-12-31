"use client";

import { type FormEvent, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MembershipDashboardData } from "@/lib/memberships/repository";
import { formatMembershipPrice } from "@/lib/memberships/validation";

interface MembershipsManagerProps {
  siteId: string;
  razorpayConfigured: boolean;
  initialData: MembershipDashboardData;
}

type SupportedCurrency = "inr" | "usd" | "eur" | "gbp" | "sgd" | "aed";

export function MembershipsManager({
  siteId,
  razorpayConfigured,
  initialData,
}: MembershipsManagerProps) {
  const idPrefix = useId();
  const [name, setName] = useState(initialData.plan?.name ?? "Paid Member");
  const [description, setDescription] = useState(
    initialData.plan?.description ?? "Unlock members-only essays and archives.",
  );
  const [priceCents, setPriceCents] = useState(
    String(initialData.plan?.priceCents ?? 29900),
  );
  const [currency, setCurrency] = useState<SupportedCurrency>(
    (initialData.plan?.currency as SupportedCurrency) ?? "inr",
  );
  const [interval, setInterval] = useState<"month" | "year">(
    initialData.plan?.interval ?? "month",
  );
  const [razorpayPlanId, setRazorpayPlanId] = useState(
    initialData.plan?.razorpayPlanId ?? "",
  );
  const [isActive, setIsActive] = useState(initialData.plan?.isActive ?? false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/membership-plan`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            priceCents: Number.parseInt(priceCents, 10),
            currency,
            interval,
            razorpayPlanId: razorpayPlanId.trim() || null,
            isActive,
          }),
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          kind: "error",
          text: payload?.error ?? "Unable to save membership plan.",
        });
        return;
      }

      setFeedback({
        kind: "success",
        text: "Membership plan saved.",
      });
    } catch {
      setFeedback({ kind: "error", text: "Network error saving plan." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      {!razorpayConfigured ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          Configure <code>RAZORPAY_KEY_ID</code>,{" "}
          <code>RAZORPAY_KEY_SECRET</code>, and{" "}
          <code>RAZORPAY_WEBHOOK_SECRET</code> in your server environment to
          enable live Razorpay subscriptions (India UPI AutoPay + international
          cards). Webhook URL: <code>/api/webhooks/razorpay</code>.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Active members</p>
          <p className="mt-1 text-2xl font-semibold">
            {initialData.counts.active + initialData.counts.trialing}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Past due / halted</p>
          <p className="mt-1 text-2xl font-semibold">
            {initialData.counts.pastDue}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Canceled</p>
          <p className="mt-1 text-2xl font-semibold">
            {initialData.counts.canceled}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-xl border border-border bg-card p-6"
      >
        <h2 className="text-lg font-semibold">Paid tier configuration</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-name`}>Plan name</Label>
            <Input
              id={`${idPrefix}-name`}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-price`}>
              Price in minor units ({" "}
              {formatMembershipPrice(
                Number.parseInt(priceCents || "0", 10) || 0,
                currency,
                interval,
              )}
              )
            </Label>
            <Input
              id={`${idPrefix}-price`}
              type="number"
              min={100}
              max={10000000}
              required
              value={priceCents}
              onChange={(event) => setPriceCents(event.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-desc`}>Description</Label>
          <Input
            id={`${idPrefix}-desc`}
            maxLength={300}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-currency`}>Currency</Label>
            <select
              id={`${idPrefix}-currency`}
              value={currency}
              onChange={(event) =>
                setCurrency(event.target.value as SupportedCurrency)
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm uppercase"
            >
              <option value="inr">INR (India UPI + Cards)</option>
              <option value="usd">USD (International Cards)</option>
              <option value="eur">EUR (International Cards)</option>
              <option value="gbp">GBP (International Cards)</option>
              <option value="sgd">SGD (International Cards)</option>
              <option value="aed">AED (International Cards)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-interval`}>Billing interval</Label>
            <select
              id={`${idPrefix}-interval`}
              value={interval}
              onChange={(event) =>
                setInterval(event.target.value as "month" | "year")
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-rzp-plan`}>
              Razorpay Plan ID (optional)
            </Label>
            <Input
              id={`${idPrefix}-rzp-plan`}
              placeholder="Auto-created if blank (plan_...)"
              value={razorpayPlanId}
              onChange={(event) => setRazorpayPlanId(event.target.value)}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          <span>Enable paid membership signup on public site</span>
        </label>

        {feedback ? (
          <p
            role="status"
            className={
              feedback.kind === "error"
                ? "text-sm text-destructive"
                : "text-sm text-emerald-700 dark:text-emerald-400"
            }
          >
            {feedback.text}
          </p>
        ) : null}

        <Button type="submit" disabled={saving} size="sm">
          {saving ? "Saving..." : "Save plan"}
        </Button>
      </form>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Members</h2>
        {initialData.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">No paid members yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {initialData.members.map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium">{member.userName}</p>
                  <p className="text-xs text-muted-foreground">
                    {member.userEmail}
                  </p>
                </div>
                <Badge variant="secondary" className="capitalize">
                  {member.status.replace("_", " ")}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
