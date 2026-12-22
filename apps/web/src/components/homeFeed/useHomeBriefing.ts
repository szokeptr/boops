import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  deriveHomeBriefing,
  FIRST_HOME_TURN,
  type HomeAsk,
  type HomeLineBot,
  orderHomeLine,
  passHomeTurn,
} from "@t3tools/client-runtime/state/homeBriefing";
import { type ProgressEntry, progressEntryKey } from "@t3tools/client-runtime/state/progress";
import type { HomeFeedChange, HomeFeedResponse } from "@t3tools/contracts";
import { useState } from "react";

import type { HomeFeedEntry, HomeFeedState } from "~/state/homeFeed";

export type LineBot = HomeLineBot<HomeFeedEntry>;
export type Ask = HomeAsk<HomeFeedEntry>;

/** An answer on its way out: the line holds still until the user has seen it go. */
export interface Answering {
  readonly order: ReadonlyArray<LineBot>;
  readonly text: string;
  readonly phase: "sending" | "sent";
}

const CLICK_MS = 240;
const SENT_MS = 900;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

// A bot may ask again under the same card, which changes `updatedAt`.
const askedVersion = (entry: HomeFeedEntry) =>
  `${entry.environmentId}:${entry.card.id}:${entry.card.updatedAt}`;
const workVersion = (entry: ProgressEntry) => `${progressEntryKey(entry)}:${entry.item.updatedAt}`;

/** Home's cards in the order they ask for the user, and whose turn it is to ask. */
export function useHomeBriefing(input: {
  readonly feed: HomeFeedState;
  readonly progress: ReadonlyArray<ProgressEntry>;
  readonly bots: ReadonlyArray<BotRow>;
  readonly nowMs: number;
  readonly update: (entry: HomeFeedEntry, change: HomeFeedChange) => Promise<boolean>;
  readonly answerProgress: (entry: ProgressEntry, text: string) => Promise<boolean>;
}) {
  const { feed, progress, bots, nowMs, update, answerProgress } = input;
  const [turn, setTurn] = useState(FIRST_HOME_TURN);
  const [answering, setAnswering] = useState<Answering | null>(null);
  // Answered cards the feed has yet to drop.
  const [answered, setAnswered] = useState<ReadonlyArray<string>>([]);
  const briefing = deriveHomeBriefing({
    entries: feed.entries.filter(
      (entry) => !answered.includes(askedVersion(entry)) && !isAnswered(entry),
    ),
    progress: progress.filter((entry) => !answered.includes(workVersion(entry))),
    bots,
    now: nowMs,
  });
  const liveOrder = orderHomeLine(briefing.line, turn);
  const front = liveOrder[0]?.key ?? null;
  // Whoever is asking keeps the spot, so a question arriving never swaps the one being read.
  // Bots load before their cards, so nobody has the spot until the feed is in.
  if (feed.loaded && answering === null && turn.front !== front) {
    setTurn({ front, skipped: turn.skipped.filter((key) => key !== front) });
  }
  const order = answering?.order ?? liveOrder;

  const answer = async (
    ask: Exclude<Ask, { type: "conversation" }>,
    response: HomeFeedResponse,
    text: string,
  ) => {
    if (answering !== null || order[0] === undefined) return;
    const clicked = Date.now();
    setAnswering({ order, text, phase: "sending" });
    const applied =
      ask.type === "card"
        ? await update(ask.entry, { type: "respond", response })
        : await answerProgress(ask.entry, text);
    if (applied) {
      await wait(CLICK_MS - (Date.now() - clicked));
      setAnswering({ order, text, phase: "sent" });
      await wait(SENT_MS);
      const version = ask.type === "card" ? askedVersion(ask.entry) : workVersion(ask.entry);
      setAnswered((current) => [...current, version]);
    }
    setAnswering(null);
  };

  return {
    briefing,
    order,
    answering,
    answer,
    /** Takes a bot out of turn. */
    ask: (key: string) =>
      setTurn({ front: key, skipped: turn.skipped.filter((skipped) => skipped !== key) }),
    /** On to the next question; the one passed over comes round again. */
    pass: () => setTurn(passHomeTurn(turn, liveOrder)),
  };
}

/** The bots that wait on the user, as Home's headline counts them, and how much each asks. */
export function homeWaitingBots(
  entries: ReadonlyArray<HomeFeedEntry>,
  bots: ReadonlyArray<BotRow>,
  nowMs: number,
  progress: ReadonlyArray<ProgressEntry>,
): ReadonlyMap<string, number> {
  const { line } = deriveHomeBriefing({
    entries: entries.filter((entry) => !isAnswered(entry)),
    progress,
    bots,
    now: nowMs,
  });
  return new Map(line.map((bot) => [bot.key, bot.asks.length]));
}

/** The feed keeps an answered question for a while; Home only asks what is still open. */
function isAnswered({ card }: HomeFeedEntry): boolean {
  return (
    (card.content.type === "question" || card.content.type === "suggestion") &&
    card.response !== null
  );
}
