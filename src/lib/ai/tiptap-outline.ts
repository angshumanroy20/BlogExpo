import {
  type TiptapBlockNode,
  type TiptapDoc,
  tiptapDocSchema,
} from "@/lib/posts/content";
import type { OutlineSection } from "./validation";

/**
 * Converts a validated outline suggestion into safe Tiptap JSON block nodes.
 * Zero HTML strings are ever constructed or inserted.
 */
export function buildOutlineBlocks(sections: OutlineSection[]): TiptapBlockNode[] {
  const blocks: TiptapBlockNode[] = [];
  for (const section of sections) {
    blocks.push({
      type: "heading",
      attrs: { level: section.level },
      content: [{ type: "text", text: section.heading }],
    });
    if (section.notes.trim().length > 0) {
      blocks.push({
        type: "paragraph",
        content: [{ type: "text", text: section.notes.trim() }],
      });
    }
  }
  return blocks;
}

export function appendBlocksToDoc(
  current: TiptapDoc,
  blocks: TiptapBlockNode[],
): TiptapDoc {
  const isEmptySingleParagraph =
    current.content.length === 1 &&
    current.content[0]?.type === "paragraph" &&
    (!current.content[0].content || current.content[0].content.length === 0);

  const next: TiptapDoc = {
    type: "doc",
    content: isEmptySingleParagraph ? [...blocks] : [...current.content, ...blocks],
  };
  return tiptapDocSchema.parse(next);
}

export function plainTextToDoc(text: string): TiptapDoc {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const content: TiptapBlockNode[] =
    paragraphs.length > 0
      ? paragraphs.map((paragraph) => ({
          type: "paragraph" as const,
          content: [{ type: "text" as const, text: paragraph }],
        }))
      : [{ type: "paragraph" }];
  return tiptapDocSchema.parse({ type: "doc", content });
}
