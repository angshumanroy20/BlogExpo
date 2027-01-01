"use client";

import { type ChangeEvent, useCallback, useEffect, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ALLOWED_MEDIA_MIME_TYPES,
  suggestAltTextFromFilename,
} from "@/lib/media/validation";

export interface ClientMediaItem {
  id: string;
  uploadedByUserId: string | null;
  url: string;
  srcSet: string;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number;
  totalSizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string;
  isUsed: boolean;
  variants: Array<{
    width: number;
    height: number;
    url: string;
    sizeBytes: number;
  }>;
  createdAt: string;
}

export interface ClientStorageUsage {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  fileCount: number;
  maxUploadBytes: number;
}

interface MediaLibraryProps {
  siteId: string;
  actorRole?: string;
  actorUserId?: string;
  s3Configured: boolean;
  initialItems?: ClientMediaItem[];
  initialUsage?: ClientStorageUsage;
  onSelect?: (item: ClientMediaItem) => void;
  compact?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaLibrary({
  siteId,
  actorRole = "author",
  actorUserId,
  s3Configured,
  initialItems = [],
  initialUsage,
  onSelect,
  compact = false,
}: MediaLibraryProps) {
  const idPrefix = useId();
  const [items, setItems] = useState<ClientMediaItem[]>(initialItems);
  const [usage, setUsage] = useState<ClientStorageUsage | undefined>(
    initialUsage,
  );
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(initialItems.length === 0 && !initialUsage);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadAlt, setUploadAlt] = useState("");
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingAltId, setEditingAltId] = useState<string | null>(null);
  const [editingAltValue, setEditingAltValue] = useState("");
  const [aiAltPendingId, setAiAltPendingId] = useState<string | null>(null);
  const [aiAltSuggestion, setAiAltSuggestion] = useState<{
    itemId: string;
    altText: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const canDeleteAny =
    actorRole === "owner" || actorRole === "admin" || actorRole === "editor";

  const fetchMedia = useCallback(
    async (searchText: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (searchText.trim()) {
          params.set("q", searchText.trim());
        }
        params.set("limit", compact ? "12" : "24");
        const response = await fetch(
          `/api/sites/${siteId}/media?${params.toString()}`,
        );
        const body = (await response.json()) as {
          items?: ClientMediaItem[];
          usage?: ClientStorageUsage;
          error?: string;
        };
        if (!response.ok) {
          setError(body.error ?? "Unable to load media library");
          return;
        }
        setItems(body.items ?? []);
        if (body.usage) {
          setUsage(body.usage);
        }
      } catch {
        setError("Unable to load media library right now.");
      } finally {
        setLoading(false);
      }
    },
    [siteId, compact],
  );

  // Fetch on initial mount when unpreloaded (e.g. editor picker) and debounce searches.
  useEffect(() => {
    const needsInitialLoad = initialItems.length === 0 && !initialUsage;
    if (query === "" && !needsInitialLoad) {
      return;
    }
    const timer = window.setTimeout(
      () => {
        void fetchMedia(query);
      },
      needsInitialLoad && query === "" ? 0 : 300,
    );
    return () => window.clearTimeout(timer);
  }, [query, fetchMedia, initialItems.length, initialUsage]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setError(null);
    setUploadStatus(null);
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
      setSelectedFile(null);
      setError(
        "SVG uploads are blocked for security. Upload a JPEG, PNG, WebP, or AVIF image.",
      );
      event.target.value = "";
      return;
    }
    if (!(ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(file.type)) {
      setSelectedFile(null);
      setError(
        "Unsupported file type. Only JPEG, PNG, WebP, and AVIF images are allowed.",
      );
      event.target.value = "";
      return;
    }
    setSelectedFile(file);
    setUploadAlt(suggestAltTextFromFilename(file.name));
  }

  async function handleUpload() {
    if (!selectedFile) {
      return;
    }
    const trimmedAlt = uploadAlt.trim();
    if (!trimmedAlt) {
      setError(
        "Please add short alt text describing the image before uploading.",
      );
      return;
    }

    setError(null);
    setUploading(true);
    setUploadStatus("Requesting secure upload link...");
    try {
      const presignRes = await fetch(`/api/sites/${siteId}/media/presign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: selectedFile.name,
          mimeType: selectedFile.type,
          sizeBytes: selectedFile.size,
          altText: trimmedAlt,
        }),
      });
      const presignBody = (await presignRes.json()) as {
        mediaId?: string;
        uploadUrl?: string;
        error?: string;
      };
      if (!presignRes.ok || !presignBody.mediaId || !presignBody.uploadUrl) {
        setError(presignBody.error ?? "Unable to prepare upload");
        setUploadStatus(null);
        return;
      }

      setUploadStatus("Uploading directly to S3-compatible storage...");
      const putRes = await fetch(presignBody.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": selectedFile.type },
        body: selectedFile,
      });
      if (!putRes.ok) {
        setError("Direct upload to storage failed. Check CORS and try again.");
        setUploadStatus(null);
        return;
      }

      setUploadStatus(
        "Validating image, stripping location metadata, and generating responsive sizes...",
      );
      const completeRes = await fetch(
        `/api/sites/${siteId}/media/${presignBody.mediaId}/complete`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ altText: trimmedAlt }),
        },
      );
      const completeBody = (await completeRes.json()) as {
        item?: ClientMediaItem;
        usage?: ClientStorageUsage;
        error?: string;
      };
      if (!completeRes.ok || !completeBody.item) {
        setError(completeBody.error ?? "Server failed to process uploaded image");
        setUploadStatus(null);
        return;
      }

      setItems((prev) => [completeBody.item as ClientMediaItem, ...prev]);
      if (completeBody.usage) {
        setUsage(completeBody.usage);
      }
      setSelectedFile(null);
      setUploadAlt("");
      setUploadStatus("Uploaded & optimized to WebP (metadata stripped).");
      if (onSelect) {
        onSelect(completeBody.item);
      }
    } catch {
      setError("Upload failed unexpectedly. Please try again.");
      setUploadStatus(null);
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveAlt(itemId: string) {
    const trimmed = editingAltValue.trim();
    if (!trimmed) {
      setError("Alt text cannot be empty.");
      return;
    }
    setError(null);
    const response = await fetch(`/api/sites/${siteId}/media/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ altText: trimmed }),
    });
    const body = (await response.json()) as {
      item?: ClientMediaItem;
      error?: string;
    };
    if (!response.ok || !body.item) {
      setError(body.error ?? "Unable to update alt text");
      return;
    }
    setItems((prev) =>
      prev.map((item) => (item.id === itemId ? (body.item as ClientMediaItem) : item)),
    );
    setEditingAltId(null);
    setEditingAltValue("");
    setAiAltSuggestion(null);
  }

  async function handleSuggestAlt(item: ClientMediaItem) {
    setError(null);
    setAiAltPendingId(item.id);
    try {
      const response = await fetch(`/api/sites/${siteId}/ai/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feature: "alt_text",
          mediaId: item.id,
          ...(item.originalFilename ? { filename: item.originalFilename } : {}),
        }),
      });
      const body = (await response.json()) as {
        suggestion?: { altText?: string };
        error?: string;
      };
      if (!response.ok || !body.suggestion?.altText) {
        setError(body.error ?? "Unable to suggest alt text.");
        return;
      }
      setAiAltSuggestion({
        itemId: item.id,
        altText: body.suggestion.altText,
      });
    } catch {
      setError("Unable to reach AI assistant right now.");
    } finally {
      setAiAltPendingId(null);
    }
  }

  async function handleDelete(item: ClientMediaItem) {
    if (!window.confirm(`Delete "${item.originalFilename ?? "this image"}"?`)) {
      return;
    }
    setError(null);
    const response = await fetch(`/api/sites/${siteId}/media/${item.id}`, {
      method: "DELETE",
    });
    const body = (await response.json()) as {
      usage?: ClientStorageUsage;
      error?: string;
    };
    if (!response.ok) {
      setError(body.error ?? "Unable to delete image");
      return;
    }
    setItems((prev) => prev.filter((row) => row.id !== item.id));
    if (body.usage) {
      setUsage(body.usage);
    }
  }

  async function handleCopy(item: ClientMediaItem) {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setError("Clipboard permission denied.");
    }
  }

  const usedPercent =
    usage && usage.limitBytes > 0
      ? Math.min(100, Math.round((usage.usedBytes / usage.limitBytes) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {usage ? (
        <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium">
              Site storage: {formatBytes(usage.usedBytes)} /{" "}
              {formatBytes(usage.limitBytes)} ({usedPercent}%)
            </span>
            <span className="text-muted-foreground">
              {usage.fileCount} {usage.fileCount === 1 ? "file" : "files"} · max{" "}
              {formatBytes(usage.maxUploadBytes)} per upload
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full transition-all ${
                usedPercent >= 85 ? "bg-destructive" : "bg-primary"
              }`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
        </div>
      ) : null}

      {!s3Configured ? (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground"
        >
          S3-compatible storage is not configured in this environment. Set{" "}
          <code className="font-mono text-xs">S3_BUCKET</code>,{" "}
          <code className="font-mono text-xs">S3_ACCESS_KEY_ID</code>,{" "}
          <code className="font-mono text-xs">S3_SECRET_ACCESS_KEY</code>, and{" "}
          <code className="font-mono text-xs">S3_PUBLIC_BASE_URL</code> to
          enable direct uploads.
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-3 rounded-lg border border-border p-4">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-file`}>Upload image</Label>
          <Input
            id={`${idPrefix}-file`}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={!s3Configured || uploading}
            onChange={handleFileChange}
          />
          <p className="text-xs text-muted-foreground">
            JPEG, PNG, WebP, or AVIF (max 10 MB). SVG uploads are blocked for
            security. Location metadata (EXIF/GPS) is stripped on the server.
          </p>
        </div>

        {selectedFile ? (
          <div className="space-y-3 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">
              Selected: <strong>{selectedFile.name}</strong> (
              {formatBytes(selectedFile.size)})
            </p>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-alt`}>
                Alt text (required for accessibility)
              </Label>
              <Input
                id={`${idPrefix}-alt`}
                value={uploadAlt}
                placeholder="Describe what appears in this image"
                onChange={(event) => setUploadAlt(event.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              disabled={uploading || !s3Configured}
              onClick={handleUpload}
            >
              {uploading ? "Processing..." : "Upload & optimize"}
            </Button>
          </div>
        ) : null}

        {uploadStatus ? (
          <p role="status" className="text-xs text-muted-foreground">
            {uploadStatus}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${idPrefix}-search`} className="sr-only">
            Search media library
          </Label>
          <Input
            id={`${idPrefix}-search`}
            type="search"
            value={query}
            placeholder="Search by alt text or filename..."
            className="max-w-sm"
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchMedia(query)}
          >
            Refresh
          </Button>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading media...</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
            {query.trim()
              ? "No images match your search."
              : "No uploaded images yet."}
          </p>
        ) : (
          <ul
            className={`grid gap-4 ${
              compact ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            {items.map((item) => {
              const canDelete =
                canDeleteAny ||
                (!item.isUsed &&
                  actorUserId !== undefined &&
                  item.uploadedByUserId === actorUserId);

              return (
                <li
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    srcSet={item.srcSet || undefined}
                    sizes="(max-width: 640px) 100vw, 320px"
                    alt={item.altText}
                    width={item.width ?? 640}
                    height={item.height ?? 360}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[16/10] w-full bg-muted object-cover"
                  />
                  <div className="flex flex-1 flex-col gap-2 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.isUsed ? (
                        <Badge variant="secondary">In use</Badge>
                      ) : null}
                      <Badge variant="outline">
                        {item.width && item.height
                          ? `${item.width}×${item.height}`
                          : "WebP"}
                      </Badge>
                      <Badge variant="outline">
                        {formatBytes(item.totalSizeBytes)}
                      </Badge>
                      {item.variants.length > 0 ? (
                        <Badge variant="outline">
                          +{item.variants.length} sizes
                        </Badge>
                      ) : null}
                    </div>

                    {editingAltId === item.id ? (
                      <div className="space-y-1.5">
                        <Input
                          aria-label="Edit alt text"
                          value={editingAltValue}
                          onChange={(event) =>
                            setEditingAltValue(event.target.value)
                          }
                        />
                        {aiAltSuggestion?.itemId === item.id ? (
                          <div className="space-y-1 rounded border border-border bg-muted/40 p-2 text-[11px]">
                            <p>{aiAltSuggestion.altText}</p>
                            <div className="flex gap-1">
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  setEditingAltValue(aiAltSuggestion.altText);
                                  setAiAltSuggestion(null);
                                }}
                              >
                                Use suggestion
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() => setAiAltSuggestion(null)}
                              >
                                Dismiss
                              </Button>
                            </div>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-1">
                          <Button
                            type="button"
                            size="xs"
                            onClick={() => void handleSaveAlt(item.id)}
                          >
                            Save
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={aiAltPendingId === item.id}
                            onClick={() => void handleSuggestAlt(item)}
                          >
                            {aiAltPendingId === item.id
                              ? "Suggesting..."
                              : "Suggest alt"}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              setEditingAltId(null);
                              setAiAltSuggestion(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="line-clamp-2 text-foreground">
                        {item.altText || "(missing alt text)"}
                      </p>
                    )}

                    {item.originalFilename ? (
                      <p className="truncate text-muted-foreground">
                        {item.originalFilename}
                      </p>
                    ) : null}

                    <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                      {onSelect ? (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => onSelect(item)}
                        >
                          Use image
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void handleCopy(item)}
                      >
                        {copiedId === item.id ? "Copied" : "Copy URL"}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setEditingAltId(item.id);
                          setEditingAltValue(item.altText);
                        }}
                      >
                        Edit alt
                      </Button>
                      {!compact && canDelete ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={item.isUsed}
                          title={
                            item.isUsed
                              ? "Detach from posts before deleting"
                              : undefined
                          }
                          onClick={() => void handleDelete(item)}
                        >
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
