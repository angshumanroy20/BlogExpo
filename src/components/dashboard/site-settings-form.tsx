"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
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
import { updateSiteSettingsSchema } from "@/lib/sites/validation";

interface SiteSettingsFormProps {
  siteId: string;
  initialName: string;
  initialTagline: string;
  initialAccentColor: string;
  canEdit: boolean;
}

export function SiteSettingsForm({
  siteId,
  initialName,
  initialTagline,
  initialAccentColor,
  canEdit,
}: SiteSettingsFormProps) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [tagline, setTagline] = useState(initialTagline);
  const [accentColor, setAccentColor] = useState(initialAccentColor);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    const parsed = updateSiteSettingsSchema.safeParse({
      name,
      tagline,
      accentColor,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check site settings");
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/sites/${siteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Unable to save settings");
        return;
      }
      setMessage("Settings saved.");
      router.refresh();
    } catch {
      setError("Unable to save settings right now.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Site settings</CardTitle>
        <CardDescription>
          {canEdit
            ? "Update basic branding for this site."
            : "Only Owners and Admins can modify site settings."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error ? (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">{message}</p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">Site name</Label>
            <Input
              id="settings-name"
              value={name}
              disabled={!canEdit}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-tagline">Tagline</Label>
            <Input
              id="settings-tagline"
              value={tagline}
              disabled={!canEdit}
              placeholder="Short description shown on your blog header"
              onChange={(event) => setTagline(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-accent">Accent color (hex)</Label>
            <Input
              id="settings-accent"
              value={accentColor}
              disabled={!canEdit}
              placeholder="#18181b"
              onChange={(event) => setAccentColor(event.target.value)}
            />
          </div>
          {canEdit ? (
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Save settings"}
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
