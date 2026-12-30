"use client";

import Image from "@tiptap/extension-image";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import {
  isSafeHref,
  isSafeImageSrc,
  type TiptapDoc,
} from "@/lib/posts/content";

interface TiptapEditorProps {
  initialContent: TiptapDoc;
  editable: boolean;
  onChange: (doc: TiptapDoc) => void;
}

export function TiptapEditor({
  initialContent,
  editable,
  onChange,
}: TiptapEditorProps) {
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
    ],
    content: initialContent,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          "min-h-[320px] w-full rounded-b-lg px-4 py-3 text-base leading-7 outline-none [&_h2]:mt-6 [&_h2]:text-2xl [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:text-xl [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:text-lg [&_h4]:font-semibold [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-sm [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_a]:underline [&_hr]:my-4 [&_hr]:border-border [&_img]:my-3 [&_img]:max-w-full [&_img]:rounded-lg",
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      onChange(activeEditor.getJSON() as TiptapDoc);
    },
  });

  if (!editor) {
    return (
      <div className="min-h-[360px] rounded-lg border border-input bg-muted/20 p-4 text-sm text-muted-foreground">
        Loading editor...
      </div>
    );
  }

  function handleSetLink() {
    if (!editor) {
      return;
    }
    const previous = editor.getAttributes("link").href as string | undefined;
    const raw = window.prompt("Enter link URL (https://, http://, mailto:, or /path):", previous ?? "https://");
    if (raw === null) {
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    if (!isSafeHref(trimmed)) {
      window.alert("Invalid or unsafe URL. Use https://, http://, mailto:, or a relative path.");
      return;
    }
    editor.chain().focus().setLink({ href: trimmed }).run();
  }

  function handleAddImage() {
    if (!editor) {
      return;
    }
    const rawSrc = window.prompt("Enter image URL (https://, http://, or /path):");
    if (!rawSrc) {
      return;
    }
    const src = rawSrc.trim();
    if (!isSafeImageSrc(src)) {
      window.alert("Invalid image URL. Use https://, http://, or a relative path.");
      return;
    }
    const alt = window.prompt("Describe this image (alt text for accessibility):", "") ?? "";
    editor.chain().focus().setImage({ src, alt: alt.trim() }).run();
  }

  return (
    <div className="rounded-lg border border-input bg-background">
      {editable ? (
        <div
          role="toolbar"
          aria-label="Formatting options"
          className="flex flex-wrap gap-1 border-b border-border bg-muted/40 p-2"
        >
          <Button
            type="button"
            variant={editor.isActive("heading", { level: 2 }) ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </Button>
          <Button
            type="button"
            variant={editor.isActive("heading", { level: 3 }) ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            H3
          </Button>
          <Button
            type="button"
            variant={editor.isActive("heading", { level: 4 }) ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleHeading({ level: 4 }).run()}
          >
            H4
          </Button>
          <Button
            type="button"
            variant={editor.isActive("bold") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            Bold
          </Button>
          <Button
            type="button"
            variant={editor.isActive("italic") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            Italic
          </Button>
          <Button
            type="button"
            variant={editor.isActive("underline") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            Underline
          </Button>
          <Button
            type="button"
            variant={editor.isActive("strike") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            Strike
          </Button>
          <Button
            type="button"
            variant={editor.isActive("code") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            Code
          </Button>
          <Button
            type="button"
            variant={editor.isActive("bulletList") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            Bullets
          </Button>
          <Button
            type="button"
            variant={editor.isActive("orderedList") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            Numbers
          </Button>
          <Button
            type="button"
            variant={editor.isActive("blockquote") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            Quote
          </Button>
          <Button
            type="button"
            variant={editor.isActive("codeBlock") ? "default" : "ghost"}
            size="xs"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            Code block
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            Rule
          </Button>
          <Button
            type="button"
            variant={editor.isActive("link") ? "default" : "ghost"}
            size="xs"
            onClick={handleSetLink}
          >
            Link
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleAddImage}
          >
            Image
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
          >
            Undo
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!editor.can().redo()}
            onClick={() => editor.chain().focus().redo().run()}
          >
            Redo
          </Button>
        </div>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  );
}
