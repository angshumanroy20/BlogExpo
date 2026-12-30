import type { ReactNode } from "react";
import {
  isSafeHref,
  isSafeImageSrc,
  type TiptapBlockNode,
  type TiptapDoc,
  type TiptapInlineNode,
  type TiptapMark,
} from "@/lib/posts/content";

function applyMarks(
  base: ReactNode,
  marks: TiptapMark[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!marks || marks.length === 0) {
    return base;
  }
  return marks.reduce<ReactNode>((node, mark, idx) => {
    const key = `${keyPrefix}-m${idx}`;
    switch (mark.type) {
      case "bold":
        return <strong key={key}>{node}</strong>;
      case "italic":
        return <em key={key}>{node}</em>;
      case "underline":
        return (
          <span key={key} className="underline underline-offset-2">
            {node}
          </span>
        );
      case "strike":
        return <s key={key}>{node}</s>;
      case "code":
        return (
          <code
            key={key}
            className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]"
          >
            {node}
          </code>
        );
      case "link": {
        if (!isSafeHref(mark.attrs.href)) {
          return node;
        }
        const isExternal = /^https?:\/\//i.test(mark.attrs.href);
        return (
          <a
            key={key}
            href={mark.attrs.href}
            rel={isExternal ? "noopener noreferrer nofollow" : undefined}
            target={isExternal && mark.attrs.target === "_blank" ? "_blank" : undefined}
            className="font-medium underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground"
          >
            {node}
          </a>
        );
      }
      default:
        return node;
    }
  }, base);
}

function renderInlineNodes(
  nodes: TiptapInlineNode[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!nodes || nodes.length === 0) {
    return null;
  }
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-i${index}`;
    switch (node.type) {
      case "text":
        return (
          <span key={key}>{applyMarks(node.text, node.marks, key)}</span>
        );
      case "hardBreak":
        return <br key={key} />;
      case "image":
        if (!isSafeImageSrc(node.attrs.src)) {
          return null;
        }
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={key}
            src={node.attrs.src}
            alt={node.attrs.alt ?? ""}
            title={node.attrs.title ?? undefined}
            loading="lazy"
            className="my-4 h-auto max-w-full rounded-lg border border-border"
          />
        );
    }
  });
}

function renderBlockNodes(
  nodes: TiptapBlockNode[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!nodes || nodes.length === 0) {
    return null;
  }
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-b${index}`;
    switch (node.type) {
      case "paragraph":
        return (
          <p key={key} className="leading-7 text-foreground/90">
            {renderInlineNodes(node.content, key)}
          </p>
        );
      case "heading": {
        const children = renderInlineNodes(node.content, key);
        if (node.attrs.level === 2) {
          return (
            <h2
              key={key}
              className="mt-8 text-2xl font-semibold tracking-tight"
            >
              {children}
            </h2>
          );
        }
        if (node.attrs.level === 3) {
          return (
            <h3
              key={key}
              className="mt-6 text-xl font-semibold tracking-tight"
            >
              {children}
            </h3>
          );
        }
        return (
          <h4 key={key} className="mt-4 text-lg font-semibold">
            {children}
          </h4>
        );
      }
      case "blockquote":
        return (
          <blockquote
            key={key}
            className="space-y-2 border-l-2 border-border pl-4 text-muted-foreground italic"
          >
            {renderBlockNodes(node.content, key)}
          </blockquote>
        );
      case "bulletList":
        return (
          <ul key={key} className="list-disc space-y-1.5 pl-6">
            {node.content?.map((item, itemIdx) => (
              <li key={`${key}-li${itemIdx}`} className="space-y-1">
                {renderBlockNodes(item.content, `${key}-li${itemIdx}`)}
              </li>
            ))}
          </ul>
        );
      case "orderedList":
        return (
          <ol
            key={key}
            start={node.attrs?.start ?? undefined}
            className="list-decimal space-y-1.5 pl-6"
          >
            {node.content?.map((item, itemIdx) => (
              <li key={`${key}-li${itemIdx}`} className="space-y-1">
                {renderBlockNodes(item.content, `${key}-li${itemIdx}`)}
              </li>
            ))}
          </ol>
        );
      case "codeBlock": {
        const codeText =
          node.content?.map((child) => child.text).join("") ?? "";
        return (
          <pre
            key={key}
            className="overflow-x-auto rounded-lg border border-border bg-muted p-4 text-sm leading-6"
          >
            <code>{codeText}</code>
          </pre>
        );
      }
      case "horizontalRule":
        return <hr key={key} className="my-6 border-border" />;
      case "image":
        if (!isSafeImageSrc(node.attrs.src)) {
          return null;
        }
        return (
          <figure key={key} className="my-6 space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={node.attrs.src}
              alt={node.attrs.alt ?? ""}
              title={node.attrs.title ?? undefined}
              loading="lazy"
              className="h-auto max-w-full rounded-lg border border-border"
            />
            {node.attrs.alt ? (
              <figcaption className="text-center text-xs text-muted-foreground">
                {node.attrs.alt}
              </figcaption>
            ) : null}
          </figure>
        );
    }
  });
}

/**
 * Pure React Server Component renderer for validated Tiptap JSON.
 * Never uses dangerouslySetInnerHTML and ships zero Tiptap JS to readers.
 */
export function PostContentRenderer({ doc }: { doc: TiptapDoc }) {
  return <div className="space-y-4">{renderBlockNodes(doc.content, "doc")}</div>;
}
