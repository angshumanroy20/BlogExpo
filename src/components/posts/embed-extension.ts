"use client";

import { mergeAttributes, Node } from "@tiptap/react";
import { isAllowedCanonicalEmbedSrc } from "@/lib/posts/content";

export interface EmbedAttributes {
  src: string;
  provider: "youtube" | "vimeo";
  title?: string | null;
}

export const SafeEmbed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: {
        default: null,
      },
      provider: {
        default: "youtube",
      },
      title: {
        default: null,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "iframe[data-blogexpo-embed]",
        getAttrs: (el) => {
          const element = el as HTMLElement;
          const src = element.getAttribute("src") ?? "";
          if (!isAllowedCanonicalEmbedSrc(src)) {
            return false;
          }
          const provider = src.includes("vimeo") ? "vimeo" : "youtube";
          return {
            src,
            provider,
            title: element.getAttribute("title"),
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const src = String(HTMLAttributes.src ?? "");
    if (!isAllowedCanonicalEmbedSrc(src)) {
      return ["div", { "data-invalid-embed": "true" }, "Unsupported embed"];
    }
    return [
      "div",
      { class: "my-4 aspect-video w-full overflow-hidden rounded-lg border" },
      [
        "iframe",
        mergeAttributes(HTMLAttributes, {
          "data-blogexpo-embed": "true",
          src,
          sandbox: "allow-scripts allow-same-origin allow-presentation",
          referrerpolicy: "no-referrer",
          loading: "lazy",
          allowfullscreen: "true",
          class: "h-full w-full border-0",
        }),
      ],
    ];
  },
});
