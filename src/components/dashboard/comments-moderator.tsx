"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  ModerationCommentItem,
  ModerationQueueCounts,
} from "@/lib/comments/repository";
import type {
  CommentModerationAction,
  CommentStatus,
} from "@/lib/comments/validation";

interface CommentsModeratorProps {
  siteId: string;
  initialStatus: CommentStatus;
  initialItems: ModerationCommentItem[];
  initialCounts: ModerationQueueCounts;
}

const STATUS_TABS: Array<{ value: CommentStatus; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "spam", label: "Spam" },
];

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CommentsModerator({
  siteId,
  initialStatus,
  initialItems,
  initialCounts,
}: CommentsModeratorProps) {
  const [activeStatus, setActiveStatus] = useState<CommentStatus>(initialStatus);
  const [items, setItems] = useState<ModerationCommentItem[]>(initialItems);
  const [counts, setCounts] = useState<ModerationQueueCounts>(initialCounts);
  const [loadingTab, setLoadingTab] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadQueue(status: CommentStatus) {
    setActiveStatus(status);
    setLoadingTab(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/comments?status=${status}`,
        { cache: "no-store" },
      );
      const data = (await response.json().catch(() => null)) as {
        items?: ModerationCommentItem[];
        counts?: ModerationQueueCounts;
        error?: string;
      } | null;
      if (!response.ok || !data?.items || !data.counts) {
        setError(data?.error ?? "Failed to load comments queue.");
        return;
      }
      setItems(data.items);
      setCounts(data.counts);
    } catch {
      setError("Network error while loading comments.");
    } finally {
      setLoadingTab(false);
    }
  }

  async function handleAction(
    commentId: string,
    action: CommentModerationAction,
  ) {
    setBusyId(commentId);
    setError(null);
    try {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? "Failed to update comment.");
        return;
      }
      await loadQueue(activeStatus);
    } catch {
      setError("Network error while moderating comment.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Comment moderation status"
        className="flex flex-wrap gap-2 border-b border-border pb-4"
      >
        {STATUS_TABS.map((tab) => {
          const isActive = activeStatus === tab.value;
          const count = counts[tab.value];
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => void loadQueue(tab.value)}
              className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-xs ${
                  isActive
                    ? "bg-background/20 text-background"
                    : "bg-muted text-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {loadingTab ? (
        <p className="text-sm text-muted-foreground">Loading comments...</p>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No {activeStatus} comments.
        </div>
      ) : (
        <ul className="space-y-4">
          {items.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <li
                key={item.id}
                className="space-y-3 rounded-lg border border-border bg-card p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">
                        {item.authorName}
                      </span>
                      {item.authorEmail ? (
                        <span className="text-xs text-muted-foreground">
                          &lt;{item.authorEmail}&gt;
                        </span>
                      ) : null}
                      <Badge variant="secondary" className="capitalize">
                        {item.status}
                      </Badge>
                      {item.parentId ? (
                        <Badge variant="outline">Reply</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      On{" "}
                      <span className="font-medium text-foreground">
                        {item.postTitle}
                      </span>{" "}
                      (/{item.postSlug}) · {formatTimestamp(item.createdAt)}
                    </p>
                  </div>
                </div>

                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
                  {item.body}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {item.status !== "approved" ? (
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleAction(item.id, "approve")}
                    >
                      Approve
                    </Button>
                  ) : null}
                  {item.status !== "pending" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void handleAction(item.id, "pending")}
                    >
                      Move to pending
                    </Button>
                  ) : null}
                  {item.status !== "spam" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void handleAction(item.id, "spam")}
                    >
                      Mark spam
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={isBusy}
                    onClick={() => void handleAction(item.id, "delete")}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
