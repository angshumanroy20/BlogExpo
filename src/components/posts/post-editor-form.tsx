"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type ClientMediaItem,
  MediaLibrary,
} from "@/components/media/media-library";
import {
  appendBlocksToDoc,
  buildOutlineBlocks,
  plainTextToDoc,
} from "@/lib/ai/tiptap-outline";
import { EMPTY_TIPTAP_DOC, type TiptapDoc } from "@/lib/posts/content";
import {
  createPostSchema,
  derivePostSlug,
  parseTagsInput,
  type PostStatus,
  type PostTransitionAction,
  updatePostSchema,
} from "@/lib/posts/validation";
import { AiAssistantPanel } from "./ai-assistant-panel";
import { TiptapEditor } from "./tiptap-editor";

type SaveStatus =
  | "idle"
  | "unsaved"
  | "saving"
  | "saved"
  | "conflict"
  | "error";

interface RevisionRow {
  id: string;
  version: number;
  title: string;
  slug: string;
  excerpt: string | null;
  changeSummary: string | null;
  editorName: string;
  createdAt: string;
}

interface PostEditorFormProps {
  mode: "create" | "edit";
  siteId: string;
  postId?: string;
  initialTitle?: string;
  initialSlug?: string;
  initialExcerpt?: string;
  initialContentJson?: TiptapDoc;
  initialCoverMediaId?: string;
  initialCoverImageUrl?: string;
  initialCoverImageAlt?: string;
  s3Configured?: boolean;
  initialSeoTitle?: string;
  initialSeoDescription?: string;
  initialCanonicalUrl?: string;
  initialNoIndex?: boolean;
  initialIsPaid?: boolean;
  initialTags?: string[];
  initialStatus?: PostStatus;
  initialScheduledAt?: string;
  initialUpdatedAt?: string;
  canEdit?: boolean;
  canPublish?: boolean;
  canSubmitReview?: boolean;
  canDelete?: boolean;
}

function toDatetimeLocalValue(iso: string | undefined): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function PostEditorForm({
  mode,
  siteId,
  postId,
  initialTitle = "",
  initialSlug = "",
  initialExcerpt = "",
  initialContentJson = EMPTY_TIPTAP_DOC,
  initialCoverMediaId,
  initialCoverImageUrl = "",
  initialCoverImageAlt = "",
  s3Configured = false,
  initialSeoTitle = "",
  initialSeoDescription = "",
  initialCanonicalUrl = "",
  initialNoIndex = false,
  initialIsPaid = false,
  initialTags = [],
  initialStatus = "draft",
  initialScheduledAt,
  initialUpdatedAt,
  canEdit = true,
  canPublish = false,
  canSubmitReview = true,
  canDelete = false,
}: PostEditorFormProps) {
  const router = useRouter();
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const slugId = `${idPrefix}-slug`;
  const excerptId = `${idPrefix}-excerpt`;
  const coverUrlId = `${idPrefix}-cover-url`;
  const coverAltId = `${idPrefix}-cover-alt`;
  const tagsId = `${idPrefix}-tags`;
  const seoTitleId = `${idPrefix}-seo-title`;
  const seoDescriptionId = `${idPrefix}-seo-description`;
  const canonicalUrlId = `${idPrefix}-canonical-url`;
  const scheduleAtId = `${idPrefix}-schedule-at`;
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState(initialSlug);
  const [slugTouched, setSlugTouched] = useState(Boolean(initialSlug));
  const [excerpt, setExcerpt] = useState(initialExcerpt);
  const [contentJson, setContentJson] = useState<TiptapDoc>(initialContentJson);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const [coverMediaId, setCoverMediaId] = useState<string | null>(
    initialCoverMediaId ?? null,
  );
  const [coverImageUrl, setCoverImageUrl] = useState(initialCoverImageUrl);
  const [coverImageAlt, setCoverImageAlt] = useState(initialCoverImageAlt);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [seoTitle, setSeoTitle] = useState(initialSeoTitle);
  const [seoDescription, setSeoDescription] = useState(initialSeoDescription);
  const [canonicalUrl, setCanonicalUrl] = useState(initialCanonicalUrl);
  const [noIndex, setNoIndex] = useState(initialNoIndex);
  const [isPaid, setIsPaid] = useState(initialIsPaid);
  const [tagsInput, setTagsInput] = useState(initialTags.join(", "));
  const [savedTags, setSavedTags] = useState<string[]>(initialTags);
  const [status, setStatus] = useState<PostStatus>(initialStatus);
  const [scheduledLocal, setScheduledLocal] = useState(
    toDatetimeLocalValue(initialScheduledAt),
  );
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(
    initialUpdatedAt,
  );
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [lastSavedLabel, setLastSavedLabel] = useState<string>("");
  const [otherTabWarning, setOtherTabWarning] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<"settings" | "history" | "ai">(
    "settings",
  );
  const [revisions, setRevisions] = useState<RevisionRow[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const hasMountedRef = useRef(false);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const tabIdRef = useRef<string>("");
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Two-tab awareness using BroadcastChannel (paired with atomic DB expectedUpdatedAt).
  useEffect(() => {
    if (
      mode !== "edit" ||
      !postId ||
      typeof window === "undefined" ||
      !("BroadcastChannel" in window)
    ) {
      return;
    }
    if (!tabIdRef.current) {
      tabIdRef.current = crypto.randomUUID();
    }
    const channel = new BroadcastChannel(`blogexpo-post:${postId}`);
    channelRef.current = channel;
    channel.postMessage({ type: "opened", tabId: tabIdRef.current });

    channel.onmessage = (event: MessageEvent<{ type?: string; tabId?: string }>) => {
      const payload = event.data;
      if (!payload || payload.tabId === tabIdRef.current) {
        return;
      }
      if (payload.type === "opened") {
        setOtherTabWarning(
          "This post is also open in another tab. Changes are protected against silent overwrites.",
        );
      } else if (payload.type === "saved") {
        conflictRef.current = true;
        setSaveStatus("conflict");
        setOtherTabWarning(
          "Another tab saved a newer version of this post. Reload to avoid overwriting it.",
        );
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [mode, postId]);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    if (!conflictRef.current) {
      setSaveStatus("unsaved");
    }
  }, []);

  const loadRevisions = useCallback(async () => {
    if (mode !== "edit" || !postId) {
      return;
    }
    setRevisionsLoading(true);
    try {
      const response = await fetch(
        `/api/sites/${siteId}/posts/${postId}/revisions`,
      );
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as { revisions?: RevisionRow[] };
      setRevisions(body.revisions ?? []);
    } finally {
      setRevisionsLoading(false);
    }
  }, [mode, siteId, postId]);

  const persistEdit = useCallback(
    async (isAutosave: boolean, saveRevision = false) => {
      if (mode !== "edit" || !postId || !canEdit || conflictRef.current) {
        return false;
      }

      const payload = {
        title,
        slug,
        excerpt,
        contentJson,
        coverMediaId,
        coverImageUrl,
        coverImageAlt,
        seoTitle,
        seoDescription,
        canonicalUrl,
        noIndex,
        isPaid,
        ...(updatedAt ? { expectedUpdatedAt: updatedAt } : {}),
        ...(saveRevision
          ? { saveRevision: true, revisionSummary: "Manual save" }
          : {}),
      };
      const parsed = updatePostSchema.safeParse(payload);
      if (!parsed.success) {
        if (!isAutosave) {
          setError(parsed.error.issues[0]?.message ?? "Check post fields");
          setSaveStatus("error");
        }
        return false;
      }

      setError(null);
      setSaveStatus("saving");
      try {
        const response = await fetch(`/api/sites/${siteId}/posts/${postId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
        const body = (await response.json()) as {
          post?: { updatedAt: string; slug: string };
          error?: string;
        };
        if (response.status === 409) {
          conflictRef.current = true;
          setSaveStatus("conflict");
          setError(
            body.error ??
              "This post was updated in another tab. Reload before saving.",
          );
          return false;
        }
        if (!response.ok || !body.post) {
          setError(body.error ?? "Unable to save post");
          setSaveStatus("error");
          return false;
        }
        setUpdatedAt(body.post.updatedAt);
        setSlug(body.post.slug);
        dirtyRef.current = false;
        setSaveStatus("saved");
        setLastSavedLabel(
          new Date(body.post.updatedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        );
        channelRef.current?.postMessage({
          type: "saved",
          tabId: tabIdRef.current,
        });
        if (!isAutosave) {
          router.refresh();
          if (saveRevision && panelOpen && panelTab === "history") {
            void loadRevisions();
          }
        }
        return true;
      } catch {
        setError("Unable to save post right now.");
        setSaveStatus("error");
        return false;
      }
    },
    [
      mode,
      postId,
      canEdit,
      siteId,
      title,
      slug,
      excerpt,
      contentJson,
      coverMediaId,
      coverImageUrl,
      coverImageAlt,
      seoTitle,
      seoDescription,
      canonicalUrl,
      noIndex,
      isPaid,
      updatedAt,
      router,
      panelOpen,
      panelTab,
      loadRevisions,
    ],
  );

  // Debounced autosave (1.5s) in edit mode.
  useEffect(() => {
    if (mode !== "edit" || !canEdit || !postId) {
      return;
    }
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (!dirtyRef.current || conflictRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void persistEdit(true, false);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    mode,
    canEdit,
    postId,
    title,
    slug,
    excerpt,
    contentJson,
    coverMediaId,
    coverImageUrl,
    coverImageAlt,
    seoTitle,
    seoDescription,
    canonicalUrl,
    noIndex,
    isPaid,
    persistEdit,
  ]);

  // Global keyboard shortcuts: Ctrl/Cmd+S save, Ctrl/Cmd+. toggle settings, Escape close drawer.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (mode === "edit" && canEdit) {
          void persistEdit(false, true);
        }
      } else if ((event.metaKey || event.ctrlKey) && event.key === ".") {
        event.preventDefault();
        setPanelOpen((prev) => !prev);
      } else if (event.key === "Escape" && panelOpen) {
        setPanelOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, canEdit, panelOpen, persistEdit]);

  async function handleSaveTags() {
    if (mode !== "edit" || !postId) {
      return;
    }
    setError(null);
    const parsedTags = parseTagsInput(tagsInput);
    const response = await fetch(`/api/sites/${siteId}/posts/${postId}/tags`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: parsedTags }),
    });
    const body = (await response.json()) as {
      tags?: Array<{ name: string }>;
      error?: string;
    };
    if (!response.ok || !body.tags) {
      setError(body.error ?? "Unable to save tags");
      return;
    }
    const nextNames = body.tags.map((tag) => tag.name);
    setSavedTags(nextNames);
    setTagsInput(nextNames.join(", "));
    setSaveStatus("saved");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (mode === "edit") {
      setPending(true);
      try {
        await persistEdit(false, true);
      } finally {
        setPending(false);
      }
      return;
    }

    const parsed = createPostSchema.safeParse({
      title,
      slug: slug || undefined,
      excerpt,
      contentJson,
      coverMediaId,
      coverImageUrl,
      coverImageAlt,
      seoTitle,
      seoDescription,
      canonicalUrl,
      noIndex,
      isPaid,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check post fields");
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json()) as {
        post?: { id: string };
        error?: string;
      };
      if (!response.ok || !body.post) {
        setError(body.error ?? "Unable to create draft");
        return;
      }
      const parsedTags = parseTagsInput(tagsInput);
      if (parsedTags.length > 0) {
        await fetch(`/api/sites/${siteId}/posts/${body.post.id}/tags`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tags: parsedTags }),
        });
      }
      router.push(`/dashboard/sites/${siteId}/posts/${body.post.id}`);
    } catch {
      setError("Unable to create draft right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleTransition(
    action: PostTransitionAction,
    scheduledAtIso?: string,
  ) {
    if (!postId) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      if (dirtyRef.current && canEdit && !conflictRef.current) {
        const saved = await persistEdit(false, false);
        if (!saved) {
          return;
        }
      }
      const response = await fetch(
        `/api/sites/${siteId}/posts/${postId}/status`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(scheduledAtIso ? { scheduledAt: scheduledAtIso } : {}),
          }),
        },
      );
      const body = (await response.json()) as {
        post?: {
          status: PostStatus;
          scheduledAt: string | null;
          updatedAt: string;
        };
        error?: string;
      };
      if (!response.ok || !body.post) {
        setError(body.error ?? "Unable to update status");
        return;
      }
      setStatus(body.post.status);
      setScheduledLocal(toDatetimeLocalValue(body.post.scheduledAt ?? undefined));
      setUpdatedAt(body.post.updatedAt);
      setSaveStatus("saved");
      if (panelOpen && panelTab === "history") {
        void loadRevisions();
      }
      router.refresh();
    } catch {
      setError("Unable to update status right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleRestoreRevision(revisionId: string) {
    if (!postId) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        `/api/sites/${siteId}/posts/${postId}/revisions/${revisionId}/restore`,
        { method: "POST" },
      );
      const body = (await response.json()) as {
        post?: {
          title: string;
          slug: string;
          excerpt: string | null;
          contentJson: TiptapDoc;
          updatedAt: string;
        };
        error?: string;
      };
      if (!response.ok || !body.post) {
        setError(body.error ?? "Unable to restore revision");
        return;
      }
      conflictRef.current = false;
      setOtherTabWarning(null);
      setTitle(body.post.title);
      setSlug(body.post.slug);
      setExcerpt(body.post.excerpt ?? "");
      setContentJson(body.post.contentJson);
      setEditorResetKey((prev) => prev + 1);
      setUpdatedAt(body.post.updatedAt);
      dirtyRef.current = false;
      setSaveStatus("saved");
      setLastSavedLabel("Restored");
      void loadRevisions();
      router.refresh();
    } catch {
      setError("Unable to restore revision right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!postId || !window.confirm("Move this post to trash?")) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/posts/${postId}`, {
        method: "DELETE",
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Unable to delete post");
        return;
      }
      router.push(`/dashboard/sites/${siteId}/posts`);
      router.refresh();
    } catch {
      setError("Unable to delete post right now.");
    } finally {
      setPending(false);
    }
  }

  const statusText: Record<SaveStatus, string> = {
    idle: mode === "create" ? "New draft" : "Up to date",
    unsaved: "Unsaved changes",
    saving: "Saving...",
    saved: lastSavedLabel ? `Saved ${lastSavedLabel}` : "Saved",
    conflict: "Conflict detected",
    error: "Save failed",
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/sites/${siteId}/posts`}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← Posts
          </Link>
          <Badge variant="secondary" className="capitalize">
            {status.replace("_", " ")}
          </Badge>
          <span
            role="status"
            aria-live="polite"
            data-testid="save-status"
            className={`text-xs ${
              saveStatus === "conflict" || saveStatus === "error"
                ? "font-medium text-destructive"
                : "text-muted-foreground"
            }`}
          >
            {statusText[saveStatus]}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === "edit" && postId ? (
            <Link
              href={`/dashboard/sites/${siteId}/posts/${postId}/preview`}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Preview
            </Link>
          ) : null}
          {canEdit ? (
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={pending || saveStatus === "conflict"}
            >
              {mode === "create"
                ? pending
                  ? "Creating..."
                  : "Create draft"
                : pending
                  ? "Saving..."
                  : "Save"}
            </Button>
          ) : null}
          {mode === "edit" && status === "draft" && canSubmitReview && !canPublish ? (
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() => handleTransition("submit_review")}
            >
              Submit for review
            </Button>
          ) : null}
          {mode === "edit" && canPublish && status !== "published" ? (
            <Button
              type="button"
              size="sm"
              disabled={pending || saveStatus === "conflict"}
              onClick={() => handleTransition("publish")}
            >
              Publish
            </Button>
          ) : null}
          <Button
            type="button"
            variant={panelOpen && panelTab === "ai" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => {
              setPanelTab("ai");
              setPanelOpen(true);
            }}
          >
            AI
          </Button>
          <Button
            type="button"
            variant={panelOpen && panelTab === "settings" ? "secondary" : "ghost"}
            size="sm"
            aria-expanded={panelOpen}
            onClick={() => {
              setPanelTab("settings");
              setPanelOpen((prev) => !prev);
            }}
          >
            Settings
          </Button>
          {mode === "edit" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPanelTab("history");
                setPanelOpen(true);
                void loadRevisions();
              }}
            >
              History
            </Button>
          ) : null}
        </div>
      </div>

      {otherTabWarning ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm"
        >
          <span>{otherTabWarning}</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => window.location.reload()}
          >
            Reload latest
          </Button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <span>{error}</span>
          {saveStatus === "conflict" ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => window.location.reload()}
            >
              Reload latest
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="mx-auto w-full max-w-3xl flex-1 space-y-4">
          <Input
            id={titleId}
            aria-label="Post title"
            value={title}
            disabled={!canEdit}
            placeholder="Post title"
            required
            className="h-auto border-0 bg-transparent px-0 text-3xl font-semibold tracking-tight shadow-none focus-visible:ring-0 sm:text-4xl"
            onChange={(event) => {
              markDirty();
              const next = event.target.value;
              setTitle(next);
              if (!slugTouched && mode === "create") {
                setSlug(derivePostSlug(next));
              }
            }}
          />

          <Suspense
            fallback={
              <div className="min-h-[380px] rounded-xl border border-input p-4 text-sm text-muted-foreground">
                Loading editor...
              </div>
            }
          >
            <TiptapEditor
              initialContent={contentJson}
              resetKey={editorResetKey}
              editable={canEdit && saveStatus !== "conflict"}
              onChange={(nextDoc) => {
                markDirty();
                setContentJson(nextDoc);
              }}
            />
          </Suspense>
        </div>

        {panelOpen ? (
          <aside
            aria-label="Post settings and revision history"
            className="fixed inset-0 z-30 flex justify-end bg-background/60 backdrop-blur-xs lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none"
          >
            <div className="h-full w-full max-w-sm overflow-y-auto border-l border-border bg-background p-4 shadow-xl lg:h-auto lg:rounded-xl lg:border lg:shadow-xs">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant={panelTab === "settings" ? "default" : "ghost"}
                    onClick={() => setPanelTab("settings")}
                  >
                    Settings
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={panelTab === "ai" ? "default" : "ghost"}
                    onClick={() => setPanelTab("ai")}
                  >
                    AI
                  </Button>
                  {mode === "edit" ? (
                    <Button
                      type="button"
                      size="xs"
                      variant={panelTab === "history" ? "default" : "ghost"}
                      onClick={() => {
                        setPanelTab("history");
                        void loadRevisions();
                      }}
                    >
                      History
                    </Button>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label="Close side panel"
                  onClick={() => setPanelOpen(false)}
                >
                  Close
                </Button>
              </div>

              {panelTab === "settings" ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={slugId}>URL slug</Label>
                    <Input
                      id={slugId}
                      value={slug}
                      disabled={!canEdit}
                      placeholder="my-first-post"
                      onChange={(event) => {
                        markDirty();
                        setSlugTouched(true);
                        setSlug(event.target.value.toLowerCase());
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={excerptId}>Excerpt</Label>
                    <Input
                      id={excerptId}
                      value={excerpt}
                      disabled={!canEdit}
                      placeholder="Short summary for listings and social cards"
                      onChange={(event) => {
                        markDirty();
                        setExcerpt(event.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={coverUrlId}>Cover image URL</Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={!canEdit}
                        onClick={() => setMediaPickerOpen(true)}
                      >
                        Choose from library
                      </Button>
                    </div>
                    <Input
                      id={coverUrlId}
                      value={coverImageUrl}
                      disabled={!canEdit}
                      placeholder="https://..."
                      onChange={(event) => {
                        markDirty();
                        setCoverMediaId(null);
                        setCoverImageUrl(event.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={coverAltId}>Cover image alt text</Label>
                    <Input
                      id={coverAltId}
                      value={coverImageAlt}
                      disabled={!canEdit}
                      placeholder="Describe the image"
                      onChange={(event) => {
                        markDirty();
                        setCoverImageAlt(event.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={tagsId}>Tags (comma-separated)</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id={tagsId}
                        value={tagsInput}
                        disabled={!canEdit}
                        placeholder="nextjs, postgres, speed"
                        onChange={(event) => setTagsInput(event.target.value)}
                      />
                      {mode === "edit" && canEdit ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleSaveTags}
                        >
                          Apply
                        </Button>
                      ) : null}
                    </div>
                    {savedTags.length > 0 ? (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {savedTags.map((tag) => (
                          <Badge key={tag} variant="outline">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-1.5 border-t border-border pt-4">
                    <Label htmlFor={seoTitleId}>SEO title</Label>
                    <Input
                      id={seoTitleId}
                      value={seoTitle}
                      disabled={!canEdit}
                      placeholder="Defaults to post title"
                      onChange={(event) => {
                        markDirty();
                        setSeoTitle(event.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={seoDescriptionId}>SEO description</Label>
                    <Input
                      id={seoDescriptionId}
                      value={seoDescription}
                      disabled={!canEdit}
                      placeholder="Defaults to excerpt"
                      onChange={(event) => {
                        markDirty();
                        setSeoDescription(event.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={canonicalUrlId}>Canonical URL</Label>
                    <Input
                      id={canonicalUrlId}
                      value={canonicalUrl}
                      disabled={!canEdit}
                      placeholder="https://..."
                      onChange={(event) => {
                        markDirty();
                        setCanonicalUrl(event.target.value);
                      }}
                    />
                  </div>

                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={noIndex}
                      disabled={!canEdit}
                      onChange={(event) => {
                        markDirty();
                        setNoIndex(event.target.checked);
                      }}
                    />
                    <span>Hide from search engines (noindex)</span>
                  </label>

                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={isPaid}
                      disabled={!canEdit}
                      onChange={(event) => {
                        markDirty();
                        setIsPaid(event.target.checked);
                      }}
                    />
                    <span>Members-only paid post (paywall)</span>
                  </label>

                  {mode === "edit" && canPublish ? (
                    <div className="space-y-2 border-t border-border pt-4">
                      <Label htmlFor={scheduleAtId}>
                        Schedule publishing
                      </Label>
                      <Input
                        id={scheduleAtId}
                        type="datetime-local"
                        value={scheduledLocal}
                        onChange={(event) =>
                          setScheduledLocal(event.target.value)
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full"
                        disabled={pending || !scheduledLocal}
                        onClick={() => {
                          const iso = new Date(scheduledLocal).toISOString();
                          void handleTransition("schedule", iso);
                        }}
                      >
                        Schedule post
                      </Button>
                      {status === "published" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={pending}
                          onClick={() => handleTransition("unpublish")}
                        >
                          Unpublish
                        </Button>
                      ) : null}
                      {status !== "archived" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-full"
                          disabled={pending}
                          onClick={() => handleTransition("archive")}
                        >
                          Archive
                        </Button>
                      ) : null}
                    </div>
                  ) : null}

                  {mode === "edit" && canDelete ? (
                    <div className="border-t border-border pt-4">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="w-full"
                        disabled={pending}
                        onClick={handleDelete}
                      >
                        Move to trash
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : panelTab === "ai" ? (
                <AiAssistantPanel
                  siteId={siteId}
                  title={title}
                  excerpt={excerpt}
                  contentJson={contentJson}
                  coverMediaId={coverMediaId}
                  canEdit={canEdit && saveStatus !== "conflict"}
                  onApplyTitle={(nextTitle) => {
                    markDirty();
                    setTitle(nextTitle);
                    if (!slugTouched && mode === "create") {
                      setSlug(derivePostSlug(nextTitle));
                    }
                  }}
                  onInsertOutline={(sections) => {
                    markDirty();
                    setContentJson((prev) =>
                      appendBlocksToDoc(prev, buildOutlineBlocks(sections)),
                    );
                    setEditorResetKey((prev) => prev + 1);
                  }}
                  onApplyGrammar={(correctedText) => {
                    markDirty();
                    setContentJson(plainTextToDoc(correctedText));
                    setEditorResetKey((prev) => prev + 1);
                  }}
                  onApplyMetaDescription={(nextDescription) => {
                    markDirty();
                    setSeoDescription(nextDescription);
                  }}
                  onApplyCoverAlt={(nextAlt) => {
                    markDirty();
                    setCoverImageAlt(nextAlt);
                  }}
                />
              ) : (
                <div className="space-y-3">
                  {revisionsLoading ? (
                    <p className="text-sm text-muted-foreground">
                      Loading history...
                    </p>
                  ) : revisions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No saved revisions yet.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {revisions.map((rev) => (
                        <li
                          key={rev.id}
                          className="space-y-1.5 rounded-md border border-border p-3 text-sm"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">v{rev.version}</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(rev.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-xs font-medium">{rev.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {rev.changeSummary ?? "Snapshot"} · {rev.editorName}
                          </p>
                          {canEdit ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={pending}
                              onClick={() => handleRestoreRevision(rev.id)}
                            >
                              Restore v{rev.version}
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {mediaPickerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose cover image from media library"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="text-base font-semibold">
                Select or upload cover image
              </h2>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setMediaPickerOpen(false)}
              >
                Close
              </Button>
            </div>
            <MediaLibrary
              siteId={siteId}
              s3Configured={s3Configured}
              compact
              onSelect={(item: ClientMediaItem) => {
                markDirty();
                setCoverMediaId(item.id);
                setCoverImageUrl(item.url);
                setCoverImageAlt(item.altText);
                setMediaPickerOpen(false);
              }}
            />
          </div>
        </div>
      ) : null}
    </form>
  );
}
