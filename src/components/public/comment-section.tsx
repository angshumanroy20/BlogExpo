"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicCommentNode } from "@/lib/comments/repository";

interface CommentSectionProps {
  postSlug: string;
  initialComments: PublicCommentNode[];
}

interface ReplyTarget {
  id: string;
  authorName: string;
}

function formatCommentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function countAllComments(nodes: PublicCommentNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countAllComments(node.replies);
  }
  return total;
}

function CommentThreadItem({
  comment,
  depth,
  onReply,
}: {
  comment: PublicCommentNode;
  depth: number;
  onReply: (target: ReplyTarget) => void;
}) {
  const dateLabel = formatCommentDate(comment.createdAt);
  const indentClass =
    depth === 0 ? "" : depth <= 3 ? "ml-4 border-l border-border pl-4 sm:ml-6" : "";

  return (
    <li className={`space-y-3 ${indentClass}`}>
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">
              {comment.authorName}
            </span>
            {dateLabel ? (
              <time dateTime={comment.createdAt}>{dateLabel}</time>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() =>
              onReply({ id: comment.id, authorName: comment.authorName })
            }
            className="font-medium underline-offset-4 hover:text-foreground hover:underline"
          >
            Reply
          </button>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
          {comment.body}
        </p>
      </div>

      {comment.replies.length > 0 ? (
        <ul className="space-y-3">
          {comment.replies.map((reply) => (
            <CommentThreadItem
              key={reply.id}
              comment={reply}
              depth={depth + 1}
              onReply={onReply}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function CommentSection({
  postSlug,
  initialComments,
}: CommentSectionProps) {
  const router = useRouter();
  const idPrefix = useId();
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [body, setBody] = useState("");
  const [website, setWebsite] = useState("");
  const formLoadedAtRef = useRef<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    formLoadedAtRef.current = Date.now();
  }, []);

  const totalCount = countAllComments(initialComments);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/public/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postSlug,
          parentId: replyTo?.id ?? null,
          authorName,
          authorEmail,
          body,
          website,
          ...(formLoadedAtRef.current !== null
            ? { formLoadedAt: formLoadedAtRef.current }
            : {}),
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        status?: string;
        message?: string;
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          kind: "error",
          message:
            payload?.error ??
            "Could not submit your comment. Please check your input and try again.",
        });
        return;
      }

      setAuthorName("");
      setAuthorEmail("");
      setBody("");
      setWebsite("");
      setReplyTo(null);
      formLoadedAtRef.current = Date.now();
      setFeedback({
        kind: "success",
        message:
          payload?.message ??
          "Thanks! Your comment has been submitted for moderation.",
      });

      if (payload?.status === "approved") {
        router.refresh();
      }
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error while submitting your comment.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="comments"
      aria-labelledby={`${idPrefix}-heading`}
      className="mx-auto max-w-2xl space-y-8 border-t border-border pt-10"
    >
      <div className="space-y-1">
        <h2
          id={`${idPrefix}-heading`}
          className="text-xl font-semibold tracking-tight"
        >
          Comments ({totalCount})
        </h2>
        <p className="text-sm text-muted-foreground">
          New reader comments are reviewed before appearing publicly.
        </p>
      </div>

      {initialComments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No comments yet. Share your thoughts below.
        </p>
      ) : (
        <ul className="space-y-4">
          {initialComments.map((comment) => (
            <CommentThreadItem
              key={comment.id}
              comment={comment}
              depth={0}
              onReply={(target) => {
                setReplyTo(target);
                setFeedback(null);
              }}
            />
          ))}
        </ul>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-border bg-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-medium">
            {replyTo ? `Reply to ${replyTo.authorName}` : "Leave a comment"}
          </h3>
          {replyTo ? (
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Cancel reply
            </button>
          ) : null}
        </div>

        {/* Honeypot anti-spam field — hidden from humans and assistive tech */}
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

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-name`}>Name</Label>
            <Input
              id={`${idPrefix}-name`}
              name="authorName"
              required
              minLength={2}
              maxLength={80}
              value={authorName}
              onChange={(event) => setAuthorName(event.target.value)}
              placeholder="Your name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-email`}>Email (optional, private)</Label>
            <Input
              id={`${idPrefix}-email`}
              name="authorEmail"
              type="email"
              maxLength={254}
              value={authorEmail}
              onChange={(event) => setAuthorEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-body`}>Comment</Label>
          <textarea
            id={`${idPrefix}-body`}
            name="body"
            required
            minLength={2}
            maxLength={2000}
            rows={4}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Write a thoughtful reply..."
            className="flex min-h-[96px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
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
          {submitting
            ? "Submitting..."
            : replyTo
              ? "Post reply"
              : "Post comment"}
        </Button>
      </form>
    </section>
  );
}
