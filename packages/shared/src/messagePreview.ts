// Rows render one line; a long reply would only be clipped by CSS.
const PREVIEW_MAX_LENGTH = 200;

// Line-start syntax first, while the newlines are still there; then inline marks.
const MARKDOWN_PREVIEW_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // What a message is about leads it as a chip; run into its first words it reads as one of them.
  [/^\[[^\]\n]*\]\(t3-context:\/\/v1\/artifact\/[^)]*\)\s*/, ""],
  [/^\s*```[^\n]*$/gm, ""],
  [/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/gm, ""],
  [/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/gm, ""],
  [/^\s{0,3}#{1,6}\s+/gm, ""],
  [/^\s{0,3}(?:>\s?)+/gm, ""],
  [/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, ""],
  [/!\[([^\]]*)\]\([^)]*\)/g, "$1"],
  [/\[([^\]]+)\]\([^)]*\)/g, "$1"],
  [/<((?:https?|mailto):[^>\s]+)>/g, "$1"],
  [/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2"],
  [/~~(?=\S)([\s\S]*?\S)~~/g, "$1"],
  [/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1$2"],
  [/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2"],
  [/`+([^`]+?)`+/g, "$1"],
  [/\|/g, " "],
];

/** One line of plain text from a markdown message, clipped for a list row. */
export function messagePreview(text: string, maxLength = PREVIEW_MAX_LENGTH): string | null {
  let plain = text;
  for (const [pattern, replacement] of MARKDOWN_PREVIEW_RULES) {
    plain = plain.replace(pattern, replacement);
  }
  const collapsed = plain.replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) return null;
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength - 1)}…` : collapsed;
}
