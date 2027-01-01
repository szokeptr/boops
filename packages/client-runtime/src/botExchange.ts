import type { BotMessageOrigin, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { resolveBotMessageToolCall } from "@t3tools/shared/t3McpToolPresentation";

import { asRecord, readResult } from "./t3ToolSummary.ts";

/** A bot this one talks with. Clients prefer its project's name and look when they have them. */
export interface BotExchangePeer {
  readonly name: string | null;
  readonly projectId: ProjectId | null;
  /** The machine it lives on; null for this conversation's own. */
  readonly environmentId: EnvironmentId | null;
}

/**
 * `waiting`: saved for a machine that did not take it when it was sent; the call cannot say when it
 * did. `stopped`: the turn ended before the call did, so it may or may not have gone out.
 */
export type SentBotMessageStatus = "sending" | "sent" | "waiting" | "stopped" | "failed";

/** This bot's message to another, from the tool call that sent it. */
export function resolveSentBotMessage(
  item: {
    readonly toolName?: string | null | undefined;
    readonly input?: unknown;
    readonly output?: unknown;
    readonly status: string;
  },
  parentProjectId: ProjectId | null,
): {
  readonly to: BotExchangePeer;
  readonly text: string;
  readonly status: SentBotMessageStatus;
} | null {
  const call = resolveBotMessageToolCall(item.toolName, item.input);
  if (call === null) return null;
  const result = readResult(item.output);
  const target = asRecord(result.data?.to);
  const environmentId = target?.environmentId ?? call.environmentId;
  return {
    to: {
      name: typeof target?.name === "string" ? target.name : null,
      projectId: (call.to ?? parentProjectId) as ProjectId | null,
      environmentId: typeof environmentId === "string" ? (environmentId as EnvironmentId) : null,
    },
    text: call.text,
    status:
      item.status === "completed"
        ? result.failed
          ? "failed"
          : result.data?.delivery === "waiting"
            ? "waiting"
            : "sent"
        : item.status === "failed"
          ? "failed"
          : item.status === "cancelled" || item.status === "interrupted"
            ? "stopped"
            : "sending",
  };
}

/** Whether two peers are one bot. Messages from before the typed origin have only a name. */
const isSamePeer = (a: BotExchangePeer, b: BotExchangePeer) =>
  a.projectId === null || b.projectId === null ? a.name === b.name : a.projectId === b.projectId;

/** `peers` with `peer` in it once, keeping whichever of its entries knows the name. */
export function withBotExchangePeer(
  peers: ReadonlyArray<BotExchangePeer>,
  peer: BotExchangePeer,
): ReadonlyArray<BotExchangePeer> {
  const index = peers.findIndex((existing) => isSamePeer(existing, peer));
  if (index < 0) return [...peers, peer];
  return peers[index]!.name !== null || peer.name === null ? peers : peers.with(index, peer);
}

type BotExchangeEntry =
  | {
      readonly kind: "message";
      readonly message: {
        readonly role: string;
        readonly context?: { readonly bot?: BotMessageOrigin | undefined } | undefined;
      };
    }
  | { readonly kind: "sent"; readonly status: SentBotMessageStatus };

const SENT_VERBS = {
  sending: "Messaging",
  sent: "Messaged",
  waiting: "Left a message for",
  stopped: "Tried to message",
  failed: "Couldn't message",
} satisfies Record<SentBotMessageStatus, string>;

/** What the pill says: the send in flight until the other bot answers, then the talk. */
export function botExchangeVerb(entries: ReadonlyArray<BotExchangeEntry>): string {
  const notices = entries.flatMap((entry) =>
    entry.kind === "message" && entry.message.role === "user" ? [entry.message] : [],
  );
  if (notices.some((message) => message.context?.bot?.undelivered !== true)) return "Talked with";
  if (notices.length > 0) return SENT_VERBS.failed;
  const last = entries.findLast((entry) => entry.kind === "sent");
  return last === undefined ? "Talked with" : SENT_VERBS[last.status];
}

/** What stands beside a message that did not simply go out. */
export const SENT_BOT_MESSAGE_LABELS: Readonly<Record<SentBotMessageStatus, string | null>> = {
  sending: "Sending…",
  sent: null,
  waiting: "Left for later",
  stopped: "Not confirmed",
  failed: "Not delivered",
};
