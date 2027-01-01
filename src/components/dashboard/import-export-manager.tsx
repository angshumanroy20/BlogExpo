"use client";

import { type FormEvent, useEffect, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ImportJobSummary } from "@/lib/import/types";

interface ImportExportManagerProps {
  siteId: string;
  initialJobs: ImportJobSummary[];
}

export function ImportExportManager({
  siteId,
  initialJobs,
}: ImportExportManagerProps) {
  const fileInputId = useId();
  const [jobs, setJobs] = useState<ImportJobSummary[]>(initialJobs);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const hasActiveJob = jobs.some(
    (job) => job.status === "queued" || job.status === "processing",
  );

  // Poll active import jobs cleanly while running in the background.
  useEffect(() => {
    if (!hasActiveJob) {
      return;
    }
    const timer = window.setInterval(async () => {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/imports`,
        { cache: "no-store" },
      );
      if (response.ok) {
        const data = (await response.json()) as { jobs?: ImportJobSummary[] };
        if (data.jobs) {
          setJobs(data.jobs);
        }
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasActiveJob, siteId]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) {
      setFeedback({ kind: "error", text: "Choose a WordPress .xml file first." });
      return;
    }
    setUploading(true);
    setFeedback(null);

    try {
      const formData = new FormData();
      formData.set("file", selectedFile);
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/imports`,
        { method: "POST", body: formData },
      );
      const payload = (await response.json().catch(() => null)) as {
        job?: ImportJobSummary;
        error?: string;
      } | null;

      if (!response.ok || !payload?.job) {
        setFeedback({
          kind: "error",
          text: payload?.error ?? "Unable to start import job.",
        });
        return;
      }

      setJobs((prev) => [payload.job!, ...prev]);
      setSelectedFile(null);
      setFeedback({
        kind: "success",
        text: `Import queued for "${payload.job.sourceFilename}" (${payload.job.totalItems} items). Processing in background…`,
      });
    } catch {
      setFeedback({ kind: "error", text: "Network error uploading WXR file." });
    } finally {
      setUploading(false);
    }
  }

  async function handleResume(jobId: string) {
    setResumingId(jobId);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/imports/${encodeURIComponent(jobId)}/resume`,
        { method: "POST" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setFeedback({
          kind: "error",
          text: data?.error ?? "Unable to resume import job.",
        });
        return;
      }
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, status: "processing" } : j)),
      );
      setFeedback({
        kind: "success",
        text: "Resumed import job in background.",
      });
    } catch {
      setFeedback({ kind: "error", text: "Network error resuming import." });
    } finally {
      setResumingId(null);
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Import from WordPress (WXR XML)</h2>
          <p className="text-sm text-muted-foreground">
            Imports posts, pages, authors, categories, tags, threaded comments,
            and images (max 10 MB). Converts HTML/Gutenberg blocks to Tiptap JSON,
            preserves slugs &amp; publish dates, adds 301 redirects for old URLs,
            and reports anything that could not be converted (such as shortcodes).
          </p>
        </div>

        <form onSubmit={handleUpload} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={fileInputId}>WordPress export file (.xml)</Label>
            <input
              id={fileInputId}
              type="file"
              accept=".xml,application/xml,text/xml"
              onChange={(event) =>
                setSelectedFile(event.target.files?.[0] ?? null)
              }
              className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1 file:text-xs file:font-medium"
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
              {feedback.text}
            </p>
          ) : null}

          <Button type="submit" disabled={uploading || !selectedFile} size="sm">
            {uploading ? "Uploading & queueing..." : "Start import"}
          </Button>
        </form>
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Full site export (zero lock-in)</h2>
          <p className="text-sm text-muted-foreground">
            Download your entire site anytime — posts, pages, revisions,
            categories, tags, comments, subscribers (without secret token hashes),
            redirects, theme config, and media manifest.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            href={`/api/sites/${encodeURIComponent(siteId)}/export?format=json`}
            download
            className={buttonVariants({ size: "sm" })}
          >
            Download full JSON archive
          </a>
          <a
            href={`/api/sites/${encodeURIComponent(siteId)}/export?format=wxr`}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Download WordPress WXR XML
          </a>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Import jobs &amp; conversion reports</h2>
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No imports run yet.</p>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => {
              const pct =
                job.totalItems > 0
                  ? Math.round((job.processedItems / job.totalItems) * 100)
                  : 100;
              const canResume =
                job.status === "paused" ||
                job.status === "failed" ||
                job.status === "queued";

              return (
                <div
                  key={job.id}
                  className="space-y-4 rounded-xl border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{job.sourceFilename}</p>
                      <p className="text-xs text-muted-foreground">
                        {job.processedItems} / {job.totalItems} items ({pct}%) ·{" "}
                        {new Date(job.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="capitalize">
                        {job.status}
                      </Badge>
                      {canResume ? (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={resumingId === job.id}
                          onClick={() => void handleResume(job.id)}
                        >
                          {resumingId === job.id ? "Resuming..." : "Resume"}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-foreground transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-4">
                    <span>Posts: {job.stats.postsImported}</span>
                    <span>Pages: {job.stats.pagesImported}</span>
                    <span>Categories: {job.stats.categoriesImported}</span>
                    <span>Tags: {job.stats.tagsImported}</span>
                    <span>Comments: {job.stats.commentsImported}</span>
                    <span>Images: {job.stats.imagesImported}</span>
                    <span>301 Redirects: {job.stats.redirectsCreated}</span>
                    <span>Skipped: {job.stats.skipped}</span>
                  </div>

                  {job.lastError ? (
                    <p className="text-xs text-destructive">
                      Last error: {job.lastError}
                    </p>
                  ) : null}

                  {job.report.length > 0 ? (
                    <details className="rounded-lg border border-border bg-muted/40 p-3">
                      <summary className="cursor-pointer text-xs font-medium">
                        Conversion report ({job.report.length}{" "}
                        {job.report.length === 1 ? "notice" : "notices"})
                      </summary>
                      <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto text-xs">
                        {job.report.map((entry, idx) => (
                          <li
                            key={`${entry.kind}-${entry.itemSlug}-${idx}`}
                            className="flex flex-wrap items-start gap-2 border-b border-border/60 pb-2 last:border-b-0"
                          >
                            <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                              {entry.kind}
                            </Badge>
                            <div className="min-w-0 flex-1">
                              <span className="font-medium text-foreground">
                                {entry.itemTitle}
                              </span>
                              {entry.itemSlug ? (
                                <span className="ml-1 text-muted-foreground">
                                  (/{entry.itemSlug})
                                </span>
                              ) : null}
                              <p className="text-muted-foreground">
                                {entry.detail}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Zero conversion issues reported.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
