"use client";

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
import type { SiteDomainItem } from "@/lib/domains/repository";

interface DomainsManagerProps {
  siteId: string;
  canManage: boolean;
  activeProvider: "vercel" | "cloudflare" | "manual";
  initialDomains: SiteDomainItem[];
}

export function DomainsManager({
  siteId,
  canManage,
  activeProvider,
  initialDomains,
}: DomainsManagerProps) {
  const [domains, setDomains] = useState<SiteDomainItem[]>(initialDomains);
  const [hostname, setHostname] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatusMessage(null);
    setBusyId("add");
    try {
      const response = await fetch(`/api/sites/${siteId}/domains`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostname }),
      });
      const body = (await response.json()) as {
        domain?: SiteDomainItem;
        error?: string;
      };
      if (!response.ok || !body.domain) {
        setError(body.error ?? "Unable to add custom domain");
        return;
      }
      setDomains((prev) => [body.domain as SiteDomainItem, ...prev]);
      setHostname("");
      setStatusMessage(
        "Domain added. Add the DNS TXT and CNAME records below, then click Verify DNS & provision SSL.",
      );
    } catch {
      setError("Unable to add custom domain right now.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleVerify(domainId: string) {
    setError(null);
    setStatusMessage(null);
    setBusyId(domainId);
    try {
      const response = await fetch(
        `/api/sites/${siteId}/domains/${domainId}/verify`,
        { method: "POST" },
      );
      const body = (await response.json()) as {
        domain?: SiteDomainItem;
        error?: string;
      };
      if (!response.ok || !body.domain) {
        setError(body.error ?? "Unable to verify domain");
        return;
      }
      setDomains((prev) =>
        prev.map((row) =>
          row.id === domainId ? (body.domain as SiteDomainItem) : row,
        ),
      );
      if (body.domain.status === "failed") {
        setError(body.domain.lastError ?? "DNS verification failed");
      } else {
        setStatusMessage(
          body.domain.sslStatus === "active"
            ? "Domain verified and SSL certificate active."
            : "Domain ownership verified. SSL provisioning updated.",
        );
      }
    } catch {
      setError("Verification request failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRefreshSsl(domainId: string) {
    setError(null);
    setStatusMessage(null);
    setBusyId(domainId);
    try {
      const response = await fetch(
        `/api/sites/${siteId}/domains/${domainId}/ssl`,
        { method: "POST" },
      );
      const body = (await response.json()) as {
        domain?: SiteDomainItem;
        error?: string;
      };
      if (!response.ok || !body.domain) {
        setError(body.error ?? "Unable to check SSL status");
        return;
      }
      setDomains((prev) =>
        prev.map((row) =>
          row.id === domainId ? (body.domain as SiteDomainItem) : row,
        ),
      );
      setStatusMessage(`SSL status: ${body.domain.sslStatus}`);
    } catch {
      setError("SSL status refresh failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(domain: SiteDomainItem) {
    if (!window.confirm(`Remove ${domain.hostname} from this site?`)) {
      return;
    }
    setError(null);
    setStatusMessage(null);
    setBusyId(domain.id);
    try {
      const response = await fetch(
        `/api/sites/${siteId}/domains/${domain.id}`,
        { method: "DELETE" },
      );
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Unable to remove domain");
        return;
      }
      setDomains((prev) => prev.filter((row) => row.id !== domain.id));
      setStatusMessage(`Removed ${domain.hostname}.`);
    } catch {
      setError("Unable to remove domain right now.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm">
        <span className="font-medium">SSL provider: </span>
        <span className="capitalize">{activeProvider}</span>
        {activeProvider === "manual" ? (
          <p className="mt-1 text-xs text-muted-foreground">
            DNS TXT ownership verification works immediately. To automate SSL certificates, configure{" "}
            <code className="font-mono">VERCEL_API_TOKEN</code> +{" "}
            <code className="font-mono">VERCEL_PROJECT_ID</code> or{" "}
            <code className="font-mono">CLOUDFLARE_API_TOKEN</code> +{" "}
            <code className="font-mono">CLOUDFLARE_ZONE_ID</code> in your server environment.
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            Verified domains are automatically provisioned for HTTPS via your configured host API.
          </p>
        )}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {statusMessage ? (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {statusMessage}
        </p>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Connect a custom domain</CardTitle>
            <CardDescription>
              Point a domain you own (for example, blog.yourdomain.com) to this publication.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAdd} className="flex flex-wrap gap-3">
              <div className="min-w-[240px] flex-1 space-y-1.5">
                <Label htmlFor="custom-domain-hostname" className="sr-only">
                  Custom domain hostname
                </Label>
                <Input
                  id="custom-domain-hostname"
                  value={hostname}
                  placeholder="blog.example.com"
                  required
                  onChange={(event) => setHostname(event.target.value)}
                />
              </div>
              <Button type="submit" disabled={busyId !== null}>
                {busyId === "add" ? "Adding..." : "Add domain"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {domains.length === 0 ? (
        <p className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
          No custom domains connected yet.
        </p>
      ) : (
        <div className="space-y-4">
          {domains.map((domain) => (
            <Card key={domain.id}>
              <CardHeader className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="font-mono text-base">
                    {domain.hostname}
                  </CardTitle>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge
                      variant={
                        domain.status === "active" ||
                        domain.status === "verified"
                          ? "secondary"
                          : "outline"
                      }
                    >
                      {domain.status.replace("_", " ")}
                    </Badge>
                    <Badge variant="outline">SSL: {domain.sslStatus}</Badge>
                  </div>
                </div>
                {domain.lastError ? (
                  <CardDescription className="text-destructive">
                    {domain.lastError}
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="font-semibold">1. Ownership TXT record</p>
                    <p className="text-muted-foreground">Host:</p>
                    <code className="block break-all rounded bg-background px-2 py-1">
                      {domain.dns.txtHost}
                    </code>
                    <p className="text-muted-foreground">Value:</p>
                    <code className="block break-all rounded bg-background px-2 py-1">
                      {domain.dns.txtValue}
                    </code>
                  </div>
                  <div className="space-y-1">
                    <p className="font-semibold">
                      2. Routing {domain.dns.routingRecordType} record
                    </p>
                    <p className="text-muted-foreground">Host:</p>
                    <code className="block break-all rounded bg-background px-2 py-1">
                      {domain.dns.routingHost}
                    </code>
                    <p className="text-muted-foreground">Target:</p>
                    <code className="block break-all rounded bg-background px-2 py-1">
                      {domain.dns.routingTarget}
                    </code>
                  </div>
                </div>

                {canManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId !== null}
                      onClick={() => void handleVerify(domain.id)}
                    >
                      {busyId === domain.id
                        ? "Checking..."
                        : "Verify DNS & provision SSL"}
                    </Button>
                    {domain.verifiedAt ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId !== null}
                        onClick={() => void handleRefreshSsl(domain.id)}
                      >
                        Refresh SSL status
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busyId !== null}
                      onClick={() => void handleDelete(domain)}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
