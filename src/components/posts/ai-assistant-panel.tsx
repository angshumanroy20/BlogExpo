"use client";

import { useEffect, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMicrousd } from "@/lib/ai/cost";
import type {
  AiFeature,
  AltTextOutput,
  GrammarFixesOutput,
  MetaDescriptionOutput,
  OutlineOutput,
  OutlineSection,
  TitleIdeasOutput,
} from "@/lib/ai/validation";
import { extractPlainText, type TiptapDoc } from "@/lib/posts/content";

interface AiQuotaDto {
  usedRequests: number;
  limitRequests: number;
  remainingRequests: number;
  usedMicrousd: number;
  limitMicrousd: number;
  remainingMicrousd: number;
  resetAtIso: string;
  exceededReason: "daily_requests" | "daily_budget" | null;
}

interface AiUsageDto {
  configured: boolean;
  provider: string | null;
  model: string | null;
  quota: AiQuotaDto;
  site30d: {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    costMicrousd: number;
  };
}

interface AiAssistantPanelProps {
  siteId: string;
  title: string;
  excerpt: string;
  contentJson: TiptapDoc;
  coverMediaId: string | null;
  canEdit: boolean;
  onApplyTitle: (title: string) => void;
  onInsertOutline: (sections: OutlineSection[]) => void;
  onApplyGrammar: (correctedText: string) => void;
  onApplyMetaDescription: (description: string) => void;
  onApplyCoverAlt: (altText: string) => void;
}

const FEATURE_TABS: Array<{ id: AiFeature; label: string }> = [
  { id: "title_ideas", label: "Titles" },
  { id: "outline", label: "Outline" },
  { id: "grammar_fixes", label: "Grammar" },
  { id: "meta_description", label: "Meta" },
  { id: "alt_text", label: "Alt text" },
];

export function AiAssistantPanel({
  siteId,
  title,
  excerpt,
  contentJson,
  coverMediaId,
  canEdit,
  onApplyTitle,
  onInsertOutline,
  onApplyGrammar,
  onApplyMetaDescription,
  onApplyCoverAlt,
}: AiAssistantPanelProps) {
  const idPrefix = useId();
  const [activeFeature, setActiveFeature] = useState<AiFeature>("title_ideas");
  const [usage, setUsage] = useState<AiUsageDto | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const [topicInput, setTopicInput] = useState("");
  const [tone, setTone] = useState<
    "clear" | "editorial" | "technical" | "conversational"
  >("clear");
  const [altContext, setAltContext] = useState("");
  const [lastCallCost, setLastCallCost] = useState<string | null>(null);

  const [titleResult, setTitleResult] = useState<TitleIdeasOutput | null>(null);
  const [outlineResult, setOutlineResult] = useState<OutlineOutput | null>(null);
  const [grammarResult, setGrammarResult] = useState<{
    original: string;
    output: GrammarFixesOutput;
  } | null>(null);
  const [metaResult, setMetaResult] = useState<MetaDescriptionOutput | null>(
    null,
  );
  const [altResult, setAltResult] = useState<AltTextOutput | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/sites/${siteId}/ai/usage`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as AiUsageDto;
      })
      .then((data) => {
        if (data) setUsage(data);
      })
      .catch(() => {
        // Ignore abort errors or transient network hiccups on initial quota readout.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingUsage(false);
        }
      });
    return () => controller.abort();
  }, [siteId]);

  function clearCurrentSuggestion(feature: AiFeature) {
    if (feature === "title_ideas") setTitleResult(null);
    if (feature === "outline") setOutlineResult(null);
    if (feature === "grammar_fixes") setGrammarResult(null);
    if (feature === "meta_description") setMetaResult(null);
    if (feature === "alt_text") setAltResult(null);
  }

  async function handleGenerate() {
    setError(null);
    setAppliedNotice(null);
    setLastCallCost(null);
    const plainContent = extractPlainText(contentJson);

    let payload: Record<string, unknown>;
    if (activeFeature === "title_ideas") {
      payload = {
        feature: "title_ideas",
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(topicInput.trim() ? { topic: topicInput.trim() } : {}),
        ...(plainContent ? { content: plainContent.slice(0, 20_000) } : {}),
        tone,
      };
    } else if (activeFeature === "outline") {
      payload = {
        feature: "outline",
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(topicInput.trim() ? { topic: topicInput.trim() } : {}),
        ...(plainContent ? { content: plainContent.slice(0, 20_000) } : {}),
      };
    } else if (activeFeature === "grammar_fixes") {
      if (!plainContent) {
        setError("Write some body text before running grammar checks.");
        return;
      }
      payload = {
        feature: "grammar_fixes",
        text: plainContent.slice(0, 12_000),
      };
    } else if (activeFeature === "meta_description") {
      payload = {
        feature: "meta_description",
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(excerpt.trim() ? { excerpt: excerpt.trim() } : {}),
        ...(plainContent ? { content: plainContent.slice(0, 20_000) } : {}),
      };
    } else {
      payload = {
        feature: "alt_text",
        ...(coverMediaId ? { mediaId: coverMediaId } : {}),
        ...(altContext.trim() ? { context: altContext.trim() } : {}),
        ...(title.trim() ? { postTitle: title.trim() } : {}),
      };
    }

    setGenerating(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/ai/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as {
        feature?: AiFeature;
        suggestion?: unknown;
        usage?: {
          estimatedCostMicrousd: number;
          promptTokens: number;
          completionTokens: number;
        };
        quota?: AiQuotaDto;
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "Unable to generate AI suggestion.");
        return;
      }
      if (body.quota) {
        setUsage((prev) =>
          prev ? { ...prev, quota: body.quota as AiQuotaDto } : prev,
        );
      }
      if (body.usage) {
        setLastCallCost(
          `${formatMicrousd(body.usage.estimatedCostMicrousd)} (${body.usage.promptTokens + body.usage.completionTokens} tokens)`,
        );
      }

      if (activeFeature === "title_ideas") {
        setTitleResult(body.suggestion as TitleIdeasOutput);
      } else if (activeFeature === "outline") {
        setOutlineResult(body.suggestion as OutlineOutput);
      } else if (activeFeature === "grammar_fixes") {
        setGrammarResult({
          original: plainContent.slice(0, 12_000),
          output: body.suggestion as GrammarFixesOutput,
        });
      } else if (activeFeature === "meta_description") {
        setMetaResult(body.suggestion as MetaDescriptionOutput);
      } else {
        setAltResult(body.suggestion as AltTextOutput);
      }
    } catch {
      setError("Network error while requesting AI suggestion.");
    } finally {
      setGenerating(false);
    }
  }

  const quotaExceeded = Boolean(usage?.quota.exceededReason);
  const notConfigured = usage !== null && !usage.configured;

  return (
    <div className="space-y-4">
      <div className="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">AI writing assistant</span>
          {usage?.model ? (
            <Badge variant="outline" className="font-mono text-[10px]">
              {usage.model}
            </Badge>
          ) : null}
        </div>
        <p className="text-muted-foreground">
          Suggestions are preview-only and are never applied until you approve
          them.
        </p>
        {loadingUsage ? (
          <p className="text-muted-foreground">Checking daily quota...</p>
        ) : usage ? (
          <p className="pt-1 text-muted-foreground" data-testid="ai-quota-summary">
            Today: {usage.quota.usedRequests}/{usage.quota.limitRequests}{" "}
            requests · {formatMicrousd(usage.quota.usedMicrousd)} /{" "}
            {formatMicrousd(usage.quota.limitMicrousd)}
            {lastCallCost ? ` · Last call: ${lastCallCost}` : ""}
          </p>
        ) : null}
      </div>

      {notConfigured ? (
        <div
          role="status"
          className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
        >
          No AI provider key is configured on the server yet. Set{" "}
          <code className="font-mono">AI_API_KEY</code> (plus optional{" "}
          <code className="font-mono">AI_PROVIDER</code>,{" "}
          <code className="font-mono">AI_BASE_URL</code>, and{" "}
          <code className="font-mono">AI_MODEL</code>) to enable live
          suggestions.
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="AI writing tools"
        className="flex flex-wrap gap-1"
      >
        {FEATURE_TABS.map((tab) => (
          <Button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeFeature === tab.id}
            size="xs"
            variant={activeFeature === tab.id ? "default" : "outline"}
            onClick={() => {
              setActiveFeature(tab.id);
              setError(null);
              setAppliedNotice(null);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {activeFeature === "title_ideas" || activeFeature === "outline" ? (
        <div className="space-y-2">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-topic`}>Topic or angle (optional)</Label>
            <Input
              id={`${idPrefix}-topic`}
              value={topicInput}
              placeholder="e.g., Why fast static blogs convert better"
              onChange={(event) => setTopicInput(event.target.value)}
            />
          </div>
          {activeFeature === "title_ideas" ? (
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-tone`}>Tone</Label>
              <select
                id={`${idPrefix}-tone`}
                value={tone}
                onChange={(event) =>
                  setTone(event.target.value as typeof tone)
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="clear">Clear &amp; direct</option>
                <option value="editorial">Editorial</option>
                <option value="technical">Technical</option>
                <option value="conversational">Conversational</option>
              </select>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeFeature === "alt_text" ? (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-alt-context`}>
            Image context (optional)
          </Label>
          <Input
            id={`${idPrefix}-alt-context`}
            value={altContext}
            placeholder="Describe what the cover image shows"
            onChange={(event) => setAltContext(event.target.value)}
          />
          {coverMediaId ? (
            <p className="text-[11px] text-muted-foreground">
              Uses your selected site cover image metadata securely on the
              server.
            </p>
          ) : null}
        </div>
      ) : null}

      <Button
        type="button"
        size="sm"
        className="w-full"
        disabled={generating || notConfigured || quotaExceeded}
        onClick={() => void handleGenerate()}
      >
        {generating
          ? "Generating..."
          : quotaExceeded
            ? "Daily limit reached"
            : "Generate suggestion"}
      </Button>

      {error ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}

      {appliedNotice ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs"
        >
          {appliedNotice}
        </p>
      ) : null}

      {/* Title Ideas Preview */}
      {activeFeature === "title_ideas" && titleResult ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Suggested titles</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => clearCurrentSuggestion("title_ideas")}
            >
              Dismiss
            </Button>
          </div>
          <ul className="space-y-2">
            {titleResult.titles.map((candidate) => (
              <li
                key={candidate}
                className="flex flex-col gap-1.5 rounded border border-border/70 p-2 text-xs"
              >
                <span>{candidate}</span>
                {canEdit ? (
                  <div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onApplyTitle(candidate);
                        setAppliedNotice("Title updated in draft.");
                      }}
                    >
                      Use title
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Outline Preview */}
      {activeFeature === "outline" && outlineResult ? (
        <div className="space-y-2 rounded-md border border-border p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Proposed outline</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => clearCurrentSuggestion("outline")}
            >
              Dismiss
            </Button>
          </div>
          <ul className="space-y-2">
            {outlineResult.sections.map((section, idx) => (
              <li
                key={`${section.level}-${section.heading}-${idx}`}
                className={section.level === 3 ? "pl-3" : ""}
              >
                <p className="font-medium">
                  H{section.level}: {section.heading}
                </p>
                {section.notes ? (
                  <p className="text-muted-foreground">{section.notes}</p>
                ) : null}
              </li>
            ))}
          </ul>
          {canEdit ? (
            <Button
              type="button"
              size="xs"
              className="w-full"
              onClick={() => {
                onInsertOutline(outlineResult.sections);
                setOutlineResult(null);
                setAppliedNotice("Outline appended to draft.");
              }}
            >
              Insert outline into post
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Grammar Fixes Preview */}
      {activeFeature === "grammar_fixes" && grammarResult ? (
        <div className="space-y-3 rounded-md border border-border p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Grammar &amp; clarity preview</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => clearCurrentSuggestion("grammar_fixes")}
            >
              Dismiss
            </Button>
          </div>
          <p className="text-muted-foreground">{grammarResult.output.summary}</p>
          {grammarResult.output.changes.length > 0 ? (
            <ul className="space-y-1.5 border-t border-border pt-2">
              {grammarResult.output.changes.map((chg, idx) => (
                <li key={`${chg.original}-${idx}`} className="space-y-0.5">
                  <p>
                    <span className="line-through text-muted-foreground">
                      {chg.original}
                    </span>{" "}
                    → <span className="font-medium">{chg.suggestion}</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {chg.reason}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="space-y-1 border-t border-border pt-2">
            <p className="font-medium">Suggested text</p>
            <p className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded bg-muted/40 p-2">
              {grammarResult.output.correctedText}
            </p>
          </div>
          {canEdit ? (
            <Button
              type="button"
              size="xs"
              className="w-full"
              onClick={() => {
                onApplyGrammar(grammarResult.output.correctedText);
                setGrammarResult(null);
                setAppliedNotice(
                  "Grammar fix applied to draft. Save or review before publishing.",
                );
              }}
            >
              Apply fix (replaces body text)
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Meta Description Preview */}
      {activeFeature === "meta_description" && metaResult ? (
        <div className="space-y-2 rounded-md border border-border p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Meta descriptions</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => clearCurrentSuggestion("meta_description")}
            >
              Dismiss
            </Button>
          </div>
          <ul className="space-y-2">
            {metaResult.descriptions.map((desc) => (
              <li
                key={desc}
                className="space-y-1.5 rounded border border-border/70 p-2"
              >
                <p>{desc}</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {desc.length}/160 chars
                  </span>
                  {canEdit ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onApplyMetaDescription(desc);
                        setAppliedNotice("SEO description updated in draft.");
                      }}
                    >
                      Use description
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Alt Text Preview */}
      {activeFeature === "alt_text" && altResult ? (
        <div className="space-y-2 rounded-md border border-border p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Suggested alt text</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => clearCurrentSuggestion("alt_text")}
            >
              Dismiss
            </Button>
          </div>
          <div className="space-y-1.5 rounded border border-border/70 p-2">
            <p>{altResult.altText}</p>
            {canEdit ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  onApplyCoverAlt(altResult.altText);
                  setAppliedNotice("Cover image alt text updated in draft.");
                }}
              >
                Use alt text
              </Button>
            ) : null}
          </div>
          {altResult.alternatives.length > 0 ? (
            <ul className="space-y-1.5">
              {altResult.alternatives.map((alt) => (
                <li
                  key={alt}
                  className="flex flex-col gap-1 rounded border border-border/50 p-2"
                >
                  <span>{alt}</span>
                  {canEdit ? (
                    <div>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          onApplyCoverAlt(alt);
                          setAppliedNotice(
                            "Cover image alt text updated in draft.",
                          );
                        }}
                      >
                        Use alternative
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
