"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EMPTY_TIPTAP_DOC, type TiptapDoc } from "@/lib/posts/content";
import {
  createPostSchema,
  derivePostSlug,
  type PostStatus,
  type PostTransitionAction,
  updatePostSchema,
} from "@/lib/posts/validation";
import { TiptapEditor } from "./tiptap-editor";

interface PostEditorFormProps {
  mode: "create" | "edit";
  siteId: string;
  postId?: string;
  initialTitle?: string;
  initialSlug?: string;
  initialExcerpt?: string;
  initialContentJson?: TiptapDoc;
  initialCoverImageUrl?: string;
  initialCoverImageAlt?: string;
  initialSeoTitle?: string;
  initialSeoDescription?: string;
  initialStatus?: PostStatus;
  initialUpdatedAt?: string;
  canEdit?: boolean;
  canPublish?: boolean;
  canSubmitReview?: boolean;
  canDelete?: boolean;
}

export function PostEditorForm({
  mode,
  siteId,
  postId,
  initialTitle = "",
  initialSlug = "",
  initialExcerpt = "",
  initialContentJson = EMPTY_TIPTAP_DOC,
  initialCoverImageUrl = "",
  initialCoverImageAlt = "",
  initialSeoTitle = "",
  initialSeoDescription = "",
  initialStatus = "draft",
  initialUpdatedAt,
  canEdit = true,
  canPublish = false,
  canSubmitReview = true,
  canDelete = false,
}: PostEditorFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState(initialSlug);
  const [slugTouched, setSlugTouched] = useState(Boolean(initialSlug));
  const [excerpt, setExcerpt] = useState(initialExcerpt);
  const [contentJson, setContentJson] = useState<TiptapDoc>(initialContentJson);
  const [coverImageUrl, setCoverImageUrl] = useState(initialCoverImageUrl);
  const [coverImageAlt, setCoverImageAlt] = useState(initialCoverImageAlt);
  const [seoTitle, setSeoTitle] = useState(initialSeoTitle);
  const [seoDescription, setSeoDescription] = useState(initialSeoDescription);
  const [status, setStatus] = useState<PostStatus>(initialStatus);
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(initialUpdatedAt);
  const [saveState, setSaveState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const hasMountedRef = useRef(false);
  const dirtyRef = useRef(false);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  const persistEdit = useCallback(
    async (isAutosave: boolean) => {
      if (mode !== "edit" || !postId || !canEdit) {
        return;
      }

      const payload = {
        title,
        slug,
        excerpt,
        contentJson,
        coverImageUrl,
        coverImageAlt,
        seoTitle,
        seoDescription,
        ...(updatedAt ? { expectedUpdatedAt: updatedAt } : {}),
      };
      const parsed = updatePostSchema.safeParse(payload);
      if (!parsed.success) {
        if (!isAutosave) {
          setError(parsed.error.issues[0]?.message ?? "Check post fields");
        }
        return;
      }

      setError(null);
      setSaveState(isAutosave ? "Autosaving..." : "Saving...");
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
        if (!response.ok || !body.post) {
          setError(body.error ?? "Unable to save post");
          setSaveState(null);
          return;
        }
        setUpdatedAt(body.post.updatedAt);
        setSlug(body.post.slug);
        dirtyRef.current = false;
        setSaveState(isAutosave ? "Autosaved" : "Saved");
        if (!isAutosave) {
          router.refresh();
        }
      } catch {
        setError("Unable to save post right now.");
        setSaveState(null);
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
      coverImageUrl,
      coverImageAlt,
      seoTitle,
      seoDescription,
      updatedAt,
      router,
    ],
  );

  // Debounced draft autosave (1.5s) in edit mode.
  useEffect(() => {
    if (mode !== "edit" || !canEdit || !postId) {
      return;
    }
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (!dirtyRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void persistEdit(true);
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
    coverImageUrl,
    coverImageAlt,
    seoTitle,
    seoDescription,
    persistEdit,
  ]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (mode === "edit") {
      setPending(true);
      try {
        await persistEdit(false);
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
      coverImageUrl,
      coverImageAlt,
      seoTitle,
      seoDescription,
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
      router.push(`/dashboard/sites/${siteId}/posts/${body.post.id}`);
      router.refresh();
    } catch {
      setError("Unable to create draft right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleTransition(action: PostTransitionAction) {
    if (!postId) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      if (dirtyRef.current && canEdit) {
        await persistEdit(false);
      }
      const response = await fetch(
        `/api/sites/${siteId}/posts/${postId}/status`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const body = (await response.json()) as {
        post?: { status: PostStatus; updatedAt: string };
        error?: string;
      };
      if (!response.ok || !body.post) {
        setError(body.error ?? "Unable to update status");
        return;
      }
      setStatus(body.post.status);
      setUpdatedAt(body.post.updatedAt);
      setSaveState(`Status updated to ${body.post.status.replace("_", " ")}`);
      router.refresh();
    } catch {
      setError("Unable to update status right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!postId || !window.confirm("Delete this post permanently?")) {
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

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="capitalize">
            {status.replace("_", " ")}
          </Badge>
          {saveState ? (
            <span className="text-xs text-muted-foreground">{saveState}</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === "edit" && postId ? (
            <Link
              href={`/dashboard/sites/${siteId}/posts/${postId}/preview`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Preview
            </Link>
          ) : null}
          {canEdit ? (
            <Button type="submit" size="sm" disabled={pending}>
              {mode === "create"
                ? pending
                  ? "Creating..."
                  : "Create draft"
                : pending
                  ? "Saving..."
                  : "Save draft"}
            </Button>
          ) : null}
          {mode === "edit" && status === "draft" && canSubmitReview && !canPublish ? (
            <Button
              type="button"
              variant="secondary"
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
              disabled={pending}
              onClick={() => handleTransition("publish")}
            >
              Publish
            </Button>
          ) : null}
          {mode === "edit" && canPublish && status === "published" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => handleTransition("unpublish")}
            >
              Unpublish
            </Button>
          ) : null}
          {mode === "edit" && canPublish && status !== "archived" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => handleTransition("archive")}
            >
              Archive
            </Button>
          ) : null}
          {mode === "edit" && canDelete ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={handleDelete}
            >
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="post-title">Title</Label>
          <Input
            id="post-title"
            value={title}
            disabled={!canEdit}
            placeholder="Write a clear, memorable title"
            required
            onChange={(event) => {
              markDirty();
              const next = event.target.value;
              setTitle(next);
              if (!slugTouched && mode === "create") {
                setSlug(derivePostSlug(next));
              }
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="post-slug">URL slug</Label>
          <Input
            id="post-slug"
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
          <Label>Body</Label>
          <Suspense
            fallback={
              <div className="min-h-[320px] rounded-lg border border-input p-4 text-sm text-muted-foreground">
                Loading editor...
              </div>
            }
          >
            <TiptapEditor
              initialContent={contentJson}
              editable={canEdit}
              onChange={(nextDoc) => {
                markDirty();
                setContentJson(nextDoc);
              }}
            />
          </Suspense>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Excerpt, Cover &amp; SEO</CardTitle>
          <CardDescription>
            Optional metadata used in article previews and search results.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="post-excerpt">Excerpt</Label>
            <Input
              id="post-excerpt"
              value={excerpt}
              disabled={!canEdit}
              placeholder="One or two sentences summarizing this post"
              onChange={(event) => {
                markDirty();
                setExcerpt(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="post-cover-url">Cover image URL</Label>
            <Input
              id="post-cover-url"
              value={coverImageUrl}
              disabled={!canEdit}
              placeholder="https://..."
              onChange={(event) => {
                markDirty();
                setCoverImageUrl(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="post-cover-alt">Cover image alt text</Label>
            <Input
              id="post-cover-alt"
              value={coverImageAlt}
              disabled={!canEdit}
              placeholder="Describe the cover image"
              onChange={(event) => {
                markDirty();
                setCoverImageAlt(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="post-seo-title">SEO title</Label>
            <Input
              id="post-seo-title"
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
            <Label htmlFor="post-seo-description">SEO description</Label>
            <Input
              id="post-seo-description"
              value={seoDescription}
              disabled={!canEdit}
              placeholder="Defaults to excerpt"
              onChange={(event) => {
                markDirty();
                setSeoDescription(event.target.value);
              }}
            />
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
