import type { EnvironmentId, HomeFeedCard, HomeFeedCardContent } from "@t3tools/contracts";

import { openItem, type BotOpenItem } from "../botDetails.ts";
import { scopedProjectKey } from "../environment/scoped.ts";
import { orderProgress } from "@t3tools/shared/progress";

import type { BotRow } from "./botList.ts";
import type { ProgressEntry } from "./progress.ts";
import { progressEntryKey } from "./progress.ts";

interface FeedEntry {
  readonly environmentId: EnvironmentId;
  readonly card: HomeFeedCard;
}

/** Something one bot waits on the user for: a card to answer, or work or a conversation it holds. */
export type HomeAsk<Entry> =
  | { readonly type: "card"; readonly key: string; readonly entry: Entry }
  | { readonly type: "progress"; readonly key: string; readonly entry: ProgressEntry }
  | {
      readonly type: "conversation";
      readonly key: string;
      readonly bot: BotRow;
      readonly waiting: NonNullable<BotRow["waiting"]>;
    };

/** One bot standing in line, however many things it asks. */
export interface HomeLineBot<Entry> {
  /** The bot's scoped project key. */
  readonly key: string;
  /** Null when the feed knows a bot the bot list does not. */
  readonly bot: BotRow | null;
  readonly asks: readonly [HomeAsk<Entry>, ...HomeAsk<Entry>[]];
}

export interface HomeBriefing<Entry> {
  readonly line: ReadonlyArray<HomeLineBot<Entry>>;
  /** Work in flight and just ended, what needs a look first; without what `line` asks about. */
  readonly progress: ReadonlyArray<ProgressEntry>;
  /** Reminders, events and unfinished checklists, most pressing first. */
  readonly tasks: ReadonlyArray<BotOpenItem<Entry>>;
  readonly notes: ReadonlyArray<Entry>;
  readonly tiles: ReadonlyArray<Entry>;
  /** Bots at work that are not also waiting on the user. */
  readonly working: ReadonlyArray<BotRow>;
}

const SECTION_BY_TYPE = {
  question: "ask",
  suggestion: "ask",
  reminder: "task",
  event: "task",
  checklist: "task",
  note: "note",
  link: "note",
  digest: "note",
  metric: "tile",
  artifact: "tile",
} as const satisfies Record<HomeFeedCardContent["type"], "ask" | "task" | "note" | "tile">;

/** Home, ordered by what each card asks of the user: answer it, do it, or read it. */
export function deriveHomeBriefing<Entry extends FeedEntry>(input: {
  readonly entries: ReadonlyArray<Entry>;
  readonly progress: ReadonlyArray<ProgressEntry>;
  readonly bots: ReadonlyArray<BotRow>;
  readonly now: number;
}): HomeBriefing<Entry> {
  const section = (name: "ask" | "task" | "note" | "tile") =>
    input.entries.filter((entry) => SECTION_BY_TYPE[entry.card.content.type] === name);
  const progress = orderProgress(input.progress);
  const line = deriveLine(section("ask"), progress, input.bots);
  const waiting = new Set(line.map((bot) => bot.key));
  const asked = new Set(
    line.flatMap((bot) =>
      bot.asks.flatMap((ask) => (ask.type === "progress" ? [ask.entry.item.id] : [])),
    ),
  );
  return {
    line,
    progress: progress.filter(({ item }) => !asked.has(item.id)),
    tasks: section("task")
      .flatMap((entry) => openItem(entry) ?? [])
      .sort(
        (a, b) =>
          taskRank(a, input.now) - taskRank(b, input.now) ||
          // Infinity - Infinity is NaN, which `||` skips, leaving undated tasks in feed order.
          dueTime(a) - dueTime(b),
      ),
    notes: section("note"),
    tiles: section("tile"),
    working: input.bots.filter((bot) => bot.status === "working" && !waiting.has(bot.key)),
  };
}

const dueTime = (task: BotOpenItem<FeedEntry>) =>
  task.dueAt === null ? Number.POSITIVE_INFINITY : Date.parse(task.dueAt);

const taskRank = (task: BotOpenItem<FeedEntry>, now: number) =>
  dueTime(task) <= now ? 0 : task.entry.card.priority === "high" ? 1 : 2;

/** Important questions first, then whoever has waited longest. */
function deriveLine<Entry extends FeedEntry>(
  entries: ReadonlyArray<Entry>,
  progress: ReadonlyArray<ProgressEntry>,
  bots: ReadonlyArray<BotRow>,
): ReadonlyArray<HomeLineBot<Entry>> {
  const asks: Array<{
    readonly botKey: string;
    readonly important: boolean;
    readonly since: number;
    readonly ask: HomeAsk<Entry>;
  }> = [
    ...entries.map((entry) => ({
      botKey: scopedProjectKey({
        environmentId: entry.environmentId,
        projectId: entry.card.projectId,
      }),
      important: entry.card.priority === "high",
      since: Date.parse(entry.card.createdAt),
      ask: {
        type: "card",
        key: `${entry.environmentId}:${entry.card.id}`,
        entry,
      } satisfies HomeAsk<Entry>,
    })),
    ...bots.flatMap((bot) =>
      bot.waiting === null
        ? []
        : [
            {
              botKey: bot.key,
              important: false,
              since: Date.parse(bot.waiting.since),
              ask: {
                type: "conversation",
                key: `${bot.key}:${bot.waiting.threadId}`,
                bot,
                waiting: bot.waiting,
              } satisfies HomeAsk<Entry>,
            },
          ],
    ),
  ];
  // A bot asks for its work what it already asks in a card or its conversation, so only one that
  // has not asked yet stands in line for it.
  const asking = new Set(asks.map((ask) => ask.botKey));
  for (const entry of progress) {
    const botKey = scopedProjectKey({
      environmentId: entry.environmentId,
      projectId: entry.item.projectId,
    });
    if (entry.item.state !== "needs-you" || asking.has(botKey)) continue;
    asking.add(botKey);
    asks.push({
      botKey,
      important: false,
      since: Date.parse(entry.item.updatedAt),
      ask: { type: "progress", key: progressEntryKey(entry), entry },
    });
  }
  asks.sort((a, b) => Number(b.important) - Number(a.important) || a.since - b.since);
  const botsByKey = new Map(bots.map((bot) => [bot.key, bot]));
  const line = new Map<string, HomeLineBot<Entry>>();
  for (const { botKey, ask } of asks) {
    const standing = line.get(botKey);
    line.set(botKey, {
      key: botKey,
      bot: botsByKey.get(botKey) ?? null,
      asks: standing ? [...standing.asks, ask] : [ask],
    });
  }
  return [...line.values()];
}

/** Whose turn it is: the bot asking now, and the ones the user passed over, oldest pass first. */
export interface HomeTurn {
  readonly front: string | null;
  readonly skipped: ReadonlyArray<string>;
}

export const FIRST_HOME_TURN: HomeTurn = { front: null, skipped: [] };

/** The line as it stands: the front bot keeps its spot until it is done or passed over. */
export function orderHomeLine<Bot extends { readonly key: string }>(
  line: ReadonlyArray<Bot>,
  turn: HomeTurn,
): ReadonlyArray<Bot> {
  const place = (bot: Bot) =>
    bot.key === turn.front
      ? -1
      : turn.skipped.includes(bot.key)
        ? turn.skipped.indexOf(bot.key) + 1
        : 0;
  return [...line].sort((a, b) => place(a) - place(b));
}

/** Sends the front bot to the back, so stepping through the line reaches every bot. */
export function passHomeTurn(
  turn: HomeTurn,
  order: ReadonlyArray<{ readonly key: string }>,
): HomeTurn {
  const [front, next] = order;
  if (front === undefined || next === undefined) return turn;
  return {
    front: next.key,
    skipped: [...turn.skipped.filter((key) => key !== front.key && key !== next.key), front.key],
  };
}
