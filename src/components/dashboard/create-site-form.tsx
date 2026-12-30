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
import { createSiteSchema, normalizeSlug } from "@/lib/sites/validation";

export function CreateSiteForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      setSlug(normalizeSlug(value));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = createSiteSchema.safeParse({ name, slug });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your site details");
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json()) as {
        site?: { id: string };
        error?: string;
      };
      if (!response.ok || !body.site) {
        setError(body.error ?? "Unable to create site");
        return;
      }
      setName("");
      setSlug("");
      setSlugTouched(false);
      router.push(`/dashboard/sites/${body.site.id}`);
      router.refresh();
    } catch {
      setError("Unable to create site right now. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create a site</CardTitle>
        <CardDescription>
          Pick a name and subdomain slug. You will start as the Site Owner.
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="site-name">Site name</Label>
              <Input
                id="site-name"
                name="name"
                placeholder="Notes on Craft"
                required
                value={name}
                onChange={(event) => handleNameChange(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="site-slug">Subdomain slug</Label>
              <Input
                id="site-slug"
                name="slug"
                placeholder="notes-on-craft"
                required
                value={slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(normalizeSlug(event.target.value));
                }}
              />
            </div>
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating..." : "Create site"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
