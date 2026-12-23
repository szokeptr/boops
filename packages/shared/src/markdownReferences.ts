import type { Nodes, Root } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";

import {
  CHAT_MARKDOWN_REMARK_PLUGINS,
  CHAT_MARKDOWN_REMARK_PLUGINS_WITH_BREAKS,
  CHAT_USER_MARKDOWN_REMARK_PLUGINS,
} from "./markdownPipeline.ts";

export interface MarkdownReference {
  readonly type: "image" | "link";
  /** As written, before any path or URL handling. */
  readonly destination: string;
  readonly label: string;
}

const processors = {
  assistant: unified().use(remarkParse).use(CHAT_MARKDOWN_REMARK_PLUGINS),
  user: unified()
    .use(remarkParse)
    .use(CHAT_MARKDOWN_REMARK_PLUGINS_WITH_BREAKS)
    .use(CHAT_USER_MARKDOWN_REMARK_PLUGINS),
};

const labelOf = (node: Nodes): string =>
  "value" in node
    ? node.type === "html"
      ? ""
      : node.value
    : "children" in node
      ? node.children.map(labelOf).join("")
      : "";

/** The images and links a message shows, in order. Those written inside code stay code. */
export function markdownReferences(
  markdown: string,
  author: keyof typeof processors,
): ReadonlyArray<MarkdownReference> {
  const processor = processors[author];
  const root = processor.runSync(processor.parse(markdown), markdown) as Root;
  const definitions = new Map<string, string>();
  const collect = (node: Nodes) => {
    if (node.type === "definition") definitions.set(node.identifier, node.url);
    if ("children" in node) node.children.forEach(collect);
  };
  collect(root);

  const references: MarkdownReference[] = [];
  const add = (type: MarkdownReference["type"], destination: string | undefined, label: string) => {
    if (destination) references.push({ type, destination, label: label.trim() });
  };
  const visit = (node: Nodes) => {
    if (node.type === "image") add("image", node.url, node.alt ?? "");
    if (node.type === "imageReference")
      add("image", definitions.get(node.identifier), node.alt ?? "");
    if (node.type === "link") add("link", node.url, labelOf(node));
    if (node.type === "linkReference") add("link", definitions.get(node.identifier), labelOf(node));
    if ("children" in node) node.children.forEach(visit);
  };
  visit(root);
  return references;
}
