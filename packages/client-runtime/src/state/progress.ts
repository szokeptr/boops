import {
  type EnvironmentId,
  type HomeFeedCardContent,
  isProgressOpen,
  type ProgressItem,
  type ProjectId,
  type ThreadId,
  WS_METHODS,
} from "@t3tools/contracts";
import { orderProgress } from "@t3tools/shared/progress";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** An environment's work in flight, and the ways a person acts on an item of it. */
export function createProgressEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** Read as `items({ environmentId, input: {} })`. */
    items: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:progress",
      tag: WS_METHODS.progressSubscribe,
    }),
    hide: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:progress:hide",
      tag: WS_METHODS.progressHide,
    }),
    answer: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:progress:answer",
      tag: WS_METHODS.progressAnswer,
    }),
  };
}

export interface ProgressEntry {
  readonly environmentId: EnvironmentId;
  /** Whether this client may hide it. */
  readonly canAct: boolean;
  readonly item: ProgressItem;
}

export const progressEntryKey = (entry: ProgressEntry) => `${entry.environmentId}:${entry.item.id}`;

const FOLDED_ROWS = 5;
const FOLDED_OPEN = 3;
const FOLDED_ENDED = 2;

/**
 * Rows to show before "Show more": everything that needs a look, then running work, and results
 * only in the room it leaves.
 */
export function foldProgress(entries: ReadonlyArray<ProgressEntry>): ReadonlyArray<ProgressEntry> {
  const isAlarm = ({ item }: ProgressEntry) =>
    item.state === "needs-you" || item.state === "failed";
  const isOpen = (entry: ProgressEntry) => !isAlarm(entry) && isProgressOpen(entry.item.state);
  const alarms = entries.filter(isAlarm);
  const open = entries.filter(isOpen).slice(0, Math.max(FOLDED_OPEN, FOLDED_ROWS - alarms.length));
  const room = Math.min(FOLDED_ENDED, Math.max(0, FOLDED_ROWS - alarms.length - open.length));
  const ended = entries.filter((entry) => !isAlarm(entry) && !isOpen(entry)).slice(0, room);
  const shown = [...alarms, ...open, ...ended];
  // Folding away a single row takes as much room as the row.
  return entries.length - shown.length <= 1 ? entries : shown;
}

/**
 * What is in flight, for the line under Home's title: "3 in progress, 1 failed". What needs the
 * user is in the title already.
 */
export function progressSummary(
  entries: ReadonlyArray<ProgressEntry>,
): { readonly label: string; readonly moving: boolean } | null {
  const count = (states: ReadonlyArray<ProgressItem["state"]>) =>
    entries.filter(({ item }) => states.includes(item.state)).length;
  const open = count(["working", "waiting"]);
  const failed = count(["failed"]);
  const parts = [open > 0 ? `${open} in progress` : null, failed > 0 ? `${failed} failed` : null];
  const label = parts.filter((part) => part !== null).join(", ");
  return label === "" ? null : { label, moving: open > 0 };
}

/** One bot's work, as its profile lists it. */
export function botProgress(
  entries: ReadonlyArray<ProgressEntry>,
  bot: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId },
): ReadonlyArray<ProgressEntry> {
  return orderProgress(
    entries.filter(
      (entry) =>
        entry.environmentId === bot.environmentId && entry.item.projectId === bot.projectId,
    ),
  );
}

/** The thread here that does the work, which a tap opens; null when it runs elsewhere. */
export function progressThreadId({ follows }: ProgressItem): ThreadId | null {
  switch (follows?.type) {
    case "task":
    case "thread":
    case "background":
      return follows.threadId;
    default:
      return null;
  }
}

/** The conversation to open for an item: the one it was started in, else the bot's main one. */
export const progressConversationId = (
  item: ProgressItem,
  bot: { readonly mainThreadId?: ThreadId | null | undefined },
): ThreadId | null => item.conversationId ?? bot.mainThreadId ?? null;

/** What work that needs the user asks, as the question card of any bot asks it. */
export const progressQuestion = (item: ProgressItem): HomeFeedCardContent => ({
  type: "question",
  title: item.note ?? "Waiting for you in its conversation",
  options: item.choices,
  allowText: true,
});

/** Where the work can be watched on the web, for a thread on another T3 server. */
export const progressLink = ({ follows }: ProgressItem): string | null =>
  follows?.type === "remote-thread" ? (follows.link ?? null) : null;

/**
 * The bot's open work its conversation does not show already. The conversation's own turn never
 * counts; helpers and commands do where the client has no line of its own for them.
 */
export function progressBesideThread(
  entries: ReadonlyArray<ProgressEntry>,
  threadId: ThreadId,
  shows: { readonly helpers: boolean },
): ReadonlyArray<ProgressEntry> {
  return entries.filter(
    ({ item }) =>
      isProgressOpen(item.state) &&
      !(shows.helpers && (item.follows?.type === "task" || item.follows?.type === "background")) &&
      !(item.follows?.type === "thread" && item.follows.threadId === threadId),
  );
}
