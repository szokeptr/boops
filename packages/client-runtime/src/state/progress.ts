import {
  type EnvironmentId,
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

/** An environment's work in flight, and hiding an item of it. */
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
  };
}

export interface ProgressEntry {
  readonly environmentId: EnvironmentId;
  /** Whether this client may hide it. */
  readonly canAct: boolean;
  readonly item: ProgressItem;
}

export const progressEntryKey = (entry: ProgressEntry) => `${entry.environmentId}:${entry.item.id}`;

const FOLDED_OPEN = 4;
const FOLDED_ENDED = 2;

/** Rows to show before "Show more": everything that needs a look, then the start of the rest. */
export function foldProgress(entries: ReadonlyArray<ProgressEntry>): ReadonlyArray<ProgressEntry> {
  let open = 0;
  let ended = 0;
  const shown = entries.filter(({ item }) => {
    if (item.state === "needs-you" || item.state === "failed") return true;
    return isProgressOpen(item.state) ? ++open <= FOLDED_OPEN : ++ended <= FOLDED_ENDED;
  });
  // Folding away a single row takes as much room as the row.
  return entries.length - shown.length <= 1 ? entries : shown;
}

/** What is in flight, for the line under Home's title: "3 in progress, 1 failed". */
export function progressSummary(entries: ReadonlyArray<ProgressEntry>): string | null {
  const open = entries.filter(({ item }) => isProgressOpen(item.state)).length;
  const failed = entries.filter(({ item }) => item.state === "failed").length;
  const parts = [open > 0 ? `${open} in progress` : null, failed > 0 ? `${failed} failed` : null];
  return parts.filter((part) => part !== null).join(", ") || null;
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
