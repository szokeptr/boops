/** The bubble a swipe over `path` would reply to, or null when it is not over one. */
export function replySwipeBubble(path: readonly EventTarget[]): HTMLElement | null {
  for (const node of path) {
    if (node instanceof HTMLElement && node.dataset.messageId !== undefined) {
      return node.querySelector<HTMLElement>("[data-message-bubble][data-replyable]");
    }
  }
  return null;
}
