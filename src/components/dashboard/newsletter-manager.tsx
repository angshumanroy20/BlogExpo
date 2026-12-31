"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { NewsletterOverview } from "@/lib/newsletter/repository";

interface NewsletterManagerProps {
  siteId: string;
  initialData: NewsletterOverview;
}

export function NewsletterManager({
  siteId,
  initialData,
}: NewsletterManagerProps) {
  const [data, setData] = useState<NewsletterOverview>(initialData);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    const res = await fetch(
      `/api/sites/${encodeURIComponent(siteId)}/newsletter`,
      { cache: "no-store" },
    );
    if (res.ok) {
      const next = (await res.json()) as NewsletterOverview;
      setData(next);
    }
  }

  async function handleSend(postId: string, postTitle: string) {
    setBusyPostId(postId);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/posts/${encodeURIComponent(postId)}/newsletter`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subject: postTitle }),
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        totalRecipients?: number;
        error?: string;
      } | null;

      if (!response.ok) {
        setMessage({
          kind: "error",
          text: payload?.error ?? "Unable to queue newsletter.",
        });
        return;
      }

      setMessage({
        kind: "success",
        text: `Queued newsletter for ${payload?.totalRecipients ?? 0} active subscriber(s). Delivery runs in the background and will never send twice.`,
      });
      await refresh();
    } catch {
      setMessage({ kind: "error", text: "Network error queuing newsletter." });
    } finally {
      setBusyPostId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Active subscribers</p>
          <p className="mt-1 text-2xl font-semibold">{data.counts.active}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Pending double opt-in</p>
          <p className="mt-1 text-2xl font-semibold">{data.counts.pending}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Unsubscribed</p>
          <p className="mt-1 text-2xl font-semibold">
            {data.counts.unsubscribed}
          </p>
        </div>
      </div>

      {message ? (
        <p
          role="status"
          className={
            message.kind === "error"
              ? "text-sm text-destructive"
              : "text-sm text-emerald-700 dark:text-emerald-400"
          }
        >
          {message.text}
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Send a published post</h2>
        {data.publishedPosts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Publish a post first to send it as a newsletter.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.publishedPosts.map((post) => (
              <li
                key={post.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <p className="font-medium">{post.title}</p>
                  <p className="text-xs text-muted-foreground">/{post.slug}</p>
                </div>
                {post.hasCampaign ? (
                  <Badge variant="secondary">Already sent</Badge>
                ) : (
                  <Button
                    size="sm"
                    disabled={busyPostId === post.id}
                    onClick={() => void handleSend(post.id, post.title)}
                  >
                    {busyPostId === post.id ? "Queueing..." : "Send newsletter"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Campaign history</h2>
        {data.campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No newsletters sent yet.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.campaigns.map((campaign) => (
              <li
                key={campaign.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium">{campaign.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    Sent {campaign.sentCount} / {campaign.totalRecipients}
                    {campaign.failedCount > 0
                      ? ` · ${campaign.failedCount} failed`
                      : ""}
                  </p>
                </div>
                <Badge variant="secondary" className="capitalize">
                  {campaign.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Recent subscribers</h2>
        {data.subscribers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No subscribers yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.subscribers.map((sub) => (
              <li
                key={sub.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"
              >
                <div>
                  <span className="font-medium">{sub.email}</span>
                  {sub.name ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      ({sub.name})
                    </span>
                  ) : null}
                </div>
                <Badge variant="outline" className="capitalize">
                  {sub.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
