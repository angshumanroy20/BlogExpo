"use client";

import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  isSafeHref,
  isSafeImageSrc,
  parseSafeEmbedUrl,
  type TiptapDoc,
} from "@/lib/posts/content";
import { SafeEmbed } from "./embed-extension";

interface TiptapEditorProps {
  initialContent: TiptapDoc;
  resetKey?: string | number;
  editable: boolean;
  onChange: (doc: TiptapDoc) => void;
}

interface SlashCommand {
  id: string;
  label: string;
  keywords: string;
  run: (editor: Editor) => void;
}

interface TopLevelBlockInfo {
  index: number;
  label: string;
  preview: string;
}

function moveTopLevelBlockInView(
  view: Editor["view"],
  fromIndex: number,
  toIndex: number,
): boolean {
  const { state } = view;
  const count = state.doc.childCount;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= count ||
    toIndex >= count ||
    fromIndex === toIndex
  ) {
    return false;
  }

  const children: ReturnType<typeof state.doc.child>[] = [];
  for (let i = 0; i < count; i += 1) {
    children.push(state.doc.child(i));
  }
  const [moved] = children.splice(fromIndex, 1);
  if (!moved) {
    return false;
  }
  children.splice(toIndex, 0, moved);

  const newDoc = state.schema.topNodeType.create(null, children);
  const tr = state.tr.replaceWith(0, state.doc.content.size, newDoc.content);
  view.dispatch(tr);
  view.focus();
  return true;
}

function moveTopLevelBlock(
  editor: Editor,
  fromIndex: number,
  toIndex: number,
): boolean {
  return moveTopLevelBlockInView(editor.view, fromIndex, toIndex);
}

function summarizeBlocks(editor: Editor): TopLevelBlockInfo[] {
  const list: TopLevelBlockInfo[] = [];
  const { doc } = editor.state;
  for (let i = 0; i < doc.childCount; i += 1) {
    const child = doc.child(i);
    const labelMap: Record<string, string> = {
      paragraph: "Paragraph",
      heading: `H${String(child.attrs.level ?? 2)}`,
      blockquote: "Quote",
      bulletList: "Bullets",
      orderedList: "Numbers",
      codeBlock: "Code",
      table: "Table",
      image: "Image",
      embed: "Embed",
      horizontalRule: "Rule",
    };
    const rawText = child.textContent.trim();
    list.push({
      index: i,
      label: labelMap[child.type.name] ?? child.type.name,
      preview: rawText ? rawText.slice(0, 38) : "(empty)",
    });
  }
  return list;
}

export function TiptapEditor({
  initialContent,
  resetKey = 0,
  editable,
  onChange,
}: TiptapEditorProps) {
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashRange, setSlashRange] = useState<{ from: number; to: number } | null>(
    null,
  );
  const [showReorderPanel, setShowReorderPanel] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [blocks, setBlocks] = useState<TopLevelBlockInfo[]>([]);
  const lastResetKeyRef = useRef(resetKey);

  const promptAndInsertImage = useCallback((activeEditor: Editor) => {
    const rawSrc = window.prompt(
      "Enter image URL (https://, http://, or /path):",
    );
    if (!rawSrc) {
      return;
    }
    const src = rawSrc.trim();
    if (!isSafeImageSrc(src)) {
      window.alert(
        "Invalid image URL. Use https://, http://, or a relative path.",
      );
      return;
    }
    const alt =
      window.prompt("Describe this image (alt text for accessibility):", "") ??
      "";
    activeEditor
      .chain()
      .focus()
      .setImage({ src, alt: alt.trim() })
      .run();
  }, []);

  const promptAndInsertEmbed = useCallback((activeEditor: Editor) => {
    const rawUrl = window.prompt("Paste a YouTube or Vimeo HTTPS URL:");
    if (!rawUrl) {
      return;
    }
    const parsed = parseSafeEmbedUrl(rawUrl);
    if (!parsed) {
      window.alert(
        "Only valid https:// YouTube or Vimeo URLs are supported for embeds.",
      );
      return;
    }
    const title = window.prompt("Optional accessible title for this embed:", "") ?? "";
    activeEditor
      .chain()
      .focus()
      .insertContent({
        type: "embed",
        attrs: {
          src: parsed.src,
          provider: parsed.provider,
          title: title.trim() || `${parsed.provider} video`,
        },
      })
      .run();
  }, []);

  const slashCommands = useMemo<SlashCommand[]>(
    () => [
      {
        id: "h2",
        label: "Heading 2",
        keywords: "h2 title section heading",
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: "h3",
        label: "Heading 3",
        keywords: "h3 subheading heading",
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: "h4",
        label: "Heading 4",
        keywords: "h4 heading",
        run: (ed) => ed.chain().focus().toggleHeading({ level: 4 }).run(),
      },
      {
        id: "bulletList",
        label: "Bullet list",
        keywords: "bullet list ul",
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: "orderedList",
        label: "Numbered list",
        keywords: "number ordered list ol",
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: "blockquote",
        label: "Quote",
        keywords: "quote blockquote callout",
        run: (ed) => ed.chain().focus().toggleBlockquote().run(),
      },
      {
        id: "codeBlock",
        label: "Code block",
        keywords: "code snippet pre",
        run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
      },
      {
        id: "table",
        label: "Table (3×3)",
        keywords: "table grid rows columns",
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
      },
      {
        id: "horizontalRule",
        label: "Divider",
        keywords: "rule divider hr line",
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
      {
        id: "image",
        label: "Image",
        keywords: "image photo picture img",
        run: promptAndInsertImage,
      },
      {
        id: "embed",
        label: "Video embed (YouTube / Vimeo)",
        keywords: "embed video youtube vimeo iframe",
        run: promptAndInsertEmbed,
      },
    ],
    [promptAndInsertImage, promptAndInsertEmbed],
  );

  const filteredCommands = useMemo(() => {
    const q = slashQuery.trim().toLowerCase();
    if (!q) {
      return slashCommands;
    }
    return slashCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) || cmd.keywords.includes(q),
    );
  }, [slashCommands, slashQuery]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [2, 3, 4],
        },
        link: {
          openOnClick: false,
          autolink: true,
          isAllowedUri: (url) => isSafeHref(url),
        },
      }),
      Image.configure({
        allowBase64: false,
      }),
      TableKit.configure({
        table: {
          resizable: false,
          HTMLAttributes: {
            class: "w-full border-collapse border border-border text-sm my-4",
          },
        },
        tableHeader: {
          HTMLAttributes: {
            class: "border border-border bg-muted/60 px-3 py-2 text-left font-medium",
          },
        },
        tableCell: {
          HTMLAttributes: {
            class: "border border-border px-3 py-2 align-top",
          },
        },
      }),
      SafeEmbed,
    ],
    content: initialContent,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-label": "Post body editor",
        class:
          "min-h-[380px] w-full px-4 py-4 text-base leading-7 outline-none sm:px-6 [&_h2]:mt-8 [&_h2]:text-2xl [&_h2]:font-semibold [&_h3]:mt-6 [&_h3]:text-xl [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:text-lg [&_h4]:font-semibold [&_p]:my-2.5 [&_ul]:my-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-sm [&_pre]:my-4 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4 [&_a]:underline [&_hr]:my-6 [&_hr]:border-border [&_img]:my-4 [&_img]:max-w-full [&_img]:rounded-lg [&_table]:w-full [&_table]:border-collapse",
      },
      handleKeyDown: (view, event) => {
        if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault();
          const { $from } = view.state.selection;
          const idx = $from.depth === 0 ? 0 : $from.index(0);
          return moveTopLevelBlockInView(
            view,
            idx,
            event.key === "ArrowUp" ? idx - 1 : idx + 1,
          );
        }
        return false;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      onChange(activeEditor.getJSON() as TiptapDoc);
      setBlocks(summarizeBlocks(activeEditor));

      // Detect slash command trigger at start of current textblock.
      const { $from } = activeEditor.state.selection;
      const parentText = $from.parent.textBetween(
        0,
        $from.parentOffset,
        undefined,
        "\ufffc",
      );
      const match = /^\/([a-z0-9 ]*)$/i.exec(parentText);
      if (match && $from.parent.type.name === "paragraph") {
        setSlashOpen(true);
        setSlashQuery(match[1] ?? "");
        setSlashIndex(0);
        setSlashRange({
          from: $from.pos - parentText.length,
          to: $from.pos,
        });
      } else {
        setSlashOpen(false);
        setSlashQuery("");
        setSlashRange(null);
      }
    },
    onCreate: ({ editor: activeEditor }) => {
      setBlocks(summarizeBlocks(activeEditor));
    },
  });

  // Reset editor document when a revision is restored.
  useEffect(() => {
    if (!editor || lastResetKeyRef.current === resetKey) {
      return;
    }
    lastResetKeyRef.current = resetKey;
    editor.commands.setContent(initialContent, { emitUpdate: false });
    setBlocks(summarizeBlocks(editor));
  }, [editor, initialContent, resetKey]);

  const executeSlashCommand = useCallback(
    (command: SlashCommand) => {
      if (!editor) {
        return;
      }
      if (slashRange) {
        editor.chain().focus().deleteRange(slashRange).run();
      }
      setSlashOpen(false);
      setSlashQuery("");
      setSlashRange(null);
      command.run(editor);
    },
    [editor, slashRange],
  );

  // Keyboard navigation while slash menu is open.
  useEffect(() => {
    if (!slashOpen || !editable) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setSlashOpen(false);
        return;
      }
      if (filteredCommands.length === 0) {
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((prev) => (prev + 1) % filteredCommands.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex(
          (prev) =>
            (prev - 1 + filteredCommands.length) % filteredCommands.length,
        );
      } else if (event.key === "Enter") {
        const chosen = filteredCommands[slashIndex];
        if (chosen) {
          event.preventDefault();
          executeSlashCommand(chosen);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [slashOpen, editable, filteredCommands, slashIndex, executeSlashCommand]);

  if (!editor) {
    return (
      <div className="min-h-[380px] rounded-lg border border-input bg-muted/20 p-4 text-sm text-muted-foreground">
        Loading editor...
      </div>
    );
  }

  function handleSetLink() {
    if (!editor) {
      return;
    }
    const previous = editor.getAttributes("link").href as string | undefined;
    const raw = window.prompt(
      "Enter link URL (https://, http://, mailto:, or /path):",
      previous ?? "https://",
    );
    if (raw === null) {
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    if (!isSafeHref(trimmed)) {
      window.alert(
        "Invalid or unsafe URL. Use https://, http://, mailto:, or a relative path.",
      );
      return;
    }
    editor.chain().focus().setLink({ href: trimmed }).run();
  }

  const inTable = editor.isActive("table");

  return (
    <div className="relative rounded-xl border border-input bg-background shadow-xs">
      {editable ? (
        <div
          role="toolbar"
          aria-label="Formatting options"
          className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border bg-muted/40 p-2 sm:flex-wrap"
        >
          <Button
            type="button"
            variant={editor.isActive("heading", { level: 2 }) ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </Button>
          <Button
            type="button"
            variant={editor.isActive("heading", { level: 3 }) ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            H3
          </Button>
          <Button
            type="button"
            variant={editor.isActive("bold") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            Bold
          </Button>
          <Button
            type="button"
            variant={editor.isActive("italic") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            Italic
          </Button>
          <Button
            type="button"
            variant={editor.isActive("underline") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            Underline
          </Button>
          <Button
            type="button"
            variant={editor.isActive("code") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            Code
          </Button>
          <Button
            type="button"
            variant={editor.isActive("bulletList") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            Bullets
          </Button>
          <Button
            type="button"
            variant={editor.isActive("orderedList") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            Numbers
          </Button>
          <Button
            type="button"
            variant={editor.isActive("blockquote") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            Quote
          </Button>
          <Button
            type="button"
            variant={editor.isActive("codeBlock") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            Code block
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          >
            Table
          </Button>
          <Button
            type="button"
            variant={editor.isActive("link") ? "default" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={handleSetLink}
          >
            Link
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => promptAndInsertImage(editor)}
          >
            Image
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => promptAndInsertEmbed(editor)}
          >
            Embed
          </Button>
          <Button
            type="button"
            variant={showReorderPanel ? "secondary" : "ghost"}
            size="xs"
            className="min-h-8 shrink-0"
            onClick={() => {
              setBlocks(summarizeBlocks(editor));
              setShowReorderPanel((prev) => !prev);
            }}
          >
            Reorder
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-h-8 shrink-0"
            disabled={!editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
          >
            Undo
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-h-8 shrink-0"
            disabled={!editor.can().redo()}
            onClick={() => editor.chain().focus().redo().run()}
          >
            Redo
          </Button>
        </div>
      ) : null}

      {editable && inTable ? (
        <div
          aria-label="Table controls"
          className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/20 px-2 py-1.5"
        >
          <span className="px-1.5 text-xs font-medium text-muted-foreground">
            Table:
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().addRowAfter().run()}
          >
            + Row
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          >
            + Col
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().deleteRow().run()}
          >
            − Row
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().deleteColumn().run()}
          >
            − Col
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().deleteTable().run()}
          >
            Delete table
          </Button>
        </div>
      ) : null}

      {editable && showReorderPanel ? (
        <div
          aria-label="Reorder blocks"
          className="border-b border-border bg-muted/20 p-3"
        >
          <p className="mb-2 text-xs text-muted-foreground">
            Drag blocks to reorder, or use arrow buttons (keyboard shortcut inside editor: Alt+ArrowUp / Alt+ArrowDown).
          </p>
          <ul className="space-y-1.5">
            {blocks.map((block) => (
              <li
                key={`${block.index}-${block.label}`}
                draggable
                onDragStart={() => setDragIndex(block.index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== block.index) {
                    moveTopLevelBlock(editor, dragIndex, block.index);
                    setBlocks(summarizeBlocks(editor));
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className="flex cursor-grab items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs active:cursor-grabbing"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="text-muted-foreground">
                    ⋮⋮
                  </span>
                  <span className="shrink-0 font-medium">{block.label}</span>
                  <span className="truncate text-muted-foreground">
                    {block.preview}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`Move block ${block.index + 1} up`}
                    disabled={block.index === 0}
                    onClick={() => {
                      moveTopLevelBlock(editor, block.index, block.index - 1);
                      setBlocks(summarizeBlocks(editor));
                    }}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`Move block ${block.index + 1} down`}
                    disabled={block.index === blocks.length - 1}
                    onClick={() => {
                      moveTopLevelBlock(editor, block.index, block.index + 1);
                      setBlocks(summarizeBlocks(editor));
                    }}
                  >
                    ↓
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="relative">
        <EditorContent editor={editor} />

        {editable && slashOpen ? (
          <div
            role="listbox"
            aria-label="Slash commands"
            className="absolute bottom-3 left-3 z-20 w-64 max-w-[calc(100%-1.5rem)] rounded-lg border border-border bg-popover p-1 shadow-lg"
          >
            {filteredCommands.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                No matching block
              </p>
            ) : (
              filteredCommands.map((cmd, idx) => (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={idx === slashIndex}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    executeSlashCommand(cmd);
                  }}
                  className={`flex w-full items-center rounded-md px-3 py-2 text-left text-sm ${
                    idx === slashIndex
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-muted"
                  }`}
                >
                  {cmd.label}
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>

      {editable ? (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Tip: type <kbd className="rounded border px-1">/</kbd> at the start of a line to insert headings, tables, quotes, code, images, or embeds.
        </p>
      ) : null}
    </div>
  );
}
