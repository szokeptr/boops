import type { BotConversationTab } from "@t3tools/client-runtime/state/bot-list";
import type { ThreadId } from "@t3tools/contracts";

const FOLDED_CONVERSATIONS = 3;

/** The side conversations worth showing first: the open one, new ones, then the latest, in place. */
export function foldedConversations(
  side: ReadonlyArray<BotConversationTab>,
  openThreadId: ThreadId | null,
): ReadonlyArray<BotConversationTab> {
  // One more row than the fold costs no more room than the button that would hide it.
  if (side.length <= FOLDED_CONVERSATIONS + 1) return side;
  const picked = new Set(
    side
      .toSorted(
        (a, b) =>
          Number(b.threadId === openThreadId) - Number(a.threadId === openThreadId) ||
          Number(b.unread) - Number(a.unread) ||
          Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt),
      )
      .slice(0, FOLDED_CONVERSATIONS),
  );
  return side.filter((tab) => picked.has(tab));
}
