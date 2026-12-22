import type { BotConversationTab, BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { ThreadId } from "@t3tools/contracts";

/**
 * Who stands on the shelf when not everyone fits: the open bot, whoever has a question, whoever
 * said something new, then whoever stood there before, so going somewhere never reshuffles them.
 */
export function standing(
  rows: ReadonlyArray<Pick<BotRow, "key" | "unread">>,
  room: number,
  now: {
    readonly openKey: string | null;
    readonly waits: (key: string) => boolean;
    readonly stood: ReadonlySet<string>;
  },
): ReadonlySet<string> {
  const rank = (row: Pick<BotRow, "key" | "unread">) =>
    row.key === now.openKey
      ? 0
      : now.waits(row.key)
        ? 1
        : row.unread
          ? 2
          : now.stood.has(row.key)
            ? 3
            : 4;
  // Sorting is stable, so equals keep the user's order.
  return new Set(
    rows
      .toSorted((a, b) => rank(a) - rank(b))
      .slice(0, room)
      .map((row) => row.key),
  );
}

const FOLDED_CONVERSATIONS = 4;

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
