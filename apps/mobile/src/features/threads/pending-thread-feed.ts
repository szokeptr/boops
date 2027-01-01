import {
  isCompactionCommandMessage,
  type ThreadGuestMessage,
  type ThreadGuestShare,
} from "@t3tools/contracts";
import type { ThreadFeedEntry } from "../../lib/threadActivity";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { threadHasCaughtUpTo } from "@t3tools/client-runtime/state/threads";
import type {
  QueuedThreadRun,
  ThreadQueueWorkflowState,
} from "@t3tools/client-runtime/state/thread-workflows";
import {
  resolveUserMessageGrouping,
  resolveUserMessagePresentation,
} from "@t3tools/client-runtime/user-message";
import * as DateTime from "effect/DateTime";
import { serializeComposerMessageForServer } from "../../lib/composerContext";
import type {
  AcknowledgedThreadMessage,
  QueuedThreadMessage,
} from "../../state/thread-outbox-model";

/**
 * A guest's message waiting for the owner's Send or Dismiss. It is a feed row, not the list
 * footer, so the feed follows it arriving and leaving the way it follows any row.
 */
export interface GuestPendingFeedEntry {
  readonly type: "guest-pending";
  readonly id: string;
  readonly createdAt: string;
  readonly guestName: string;
  readonly message: ThreadGuestMessage;
}

export type PendingThreadFeedEntry = ThreadFeedEntry & {
  readonly pendingMessage?: QueuedThreadMessage;
  readonly acknowledged?: boolean;
  /** The server holds the message until the bot's current turn ends. */
  readonly queued?: boolean;
};

// An acknowledged row stops being pending once the thread catches up to it,
// even when the feed hides that message (a rolled-back or cancelled run).
export function selectPendingAcknowledgedMessages(
  acknowledged: ReadonlyArray<AcknowledgedThreadMessage>,
  thread: {
    readonly threadKey: string | null;
    readonly queuedMessages: ReadonlyArray<QueuedThreadMessage>;
    readonly sequence: number;
    readonly projectedMessages: ReadonlyArray<{ readonly id: string }> | undefined;
  },
): ReadonlyArray<AcknowledgedThreadMessage> {
  return acknowledged.filter(
    (message) =>
      scopedThreadKey(message.environmentId, message.threadId) === thread.threadKey &&
      !thread.queuedMessages.some((queued) => queued.messageId === message.messageId) &&
      !threadHasCaughtUpTo(message, {
        sequence: thread.sequence,
        messages: thread.projectedMessages,
      }),
  );
}

/** A row of the thread feed's list. */
export type ThreadFeedRow = PendingThreadFeedEntry | GuestPendingFeedEntry;

export type GroupedThreadFeedRow = ThreadFeedRow & {
  readonly messageGrouping: ReturnType<typeof resolveUserMessageGrouping>;
};

export function createThreadFeedGrouping() {
  const rows = new WeakMap<ThreadFeedRow, GroupedThreadFeedRow>();
  const ungrouped = resolveUserMessageGrouping(undefined, undefined, undefined);
  return (
    feed: ReadonlyArray<ThreadFeedRow>,
    options: {
      readonly workflowOpeningMessageId?: string;
      readonly setupAnchorIndex?: number;
      /** A bot's DM also stacks the bot's run of replies. */
      readonly directMessage?: boolean;
    },
  ): ReadonlyArray<GroupedThreadFeedRow> => {
    const isBotBubble = (index: number) => {
      const entry = feed[index];
      return (
        entry?.type === "sent-message" ||
        (entry?.type === "message" && entry.message.role === "assistant")
      );
    };
    const groupingMessage = (index: number) => {
      const entry = feed[index];
      return entry?.type === "message" &&
        entry.message.role === "user" &&
        !isCompactionCommandFeedEntry(entry) &&
        entry.message.id !== options.workflowOpeningMessageId
        ? entry.message
        : undefined;
    };
    // A steer above the queue keeps its own status, which only the last bubble of a group shows.
    const endsAboveQueue = (index: number) => {
      const entry = feed[index];
      const next = feed[index + 1];
      return (
        entry?.type === "message" &&
        next?.type === "message" &&
        next.queued === true &&
        entry.queued !== true &&
        (entry.pendingMessage !== undefined ||
          entry.message.inputIntent === "steer" ||
          entry.message.inputIntent === "promoted_queued_to_steer")
      );
    };
    return feed.map((entry, index) => {
      const message = groupingMessage(index);
      const grouping =
        options.directMessage && isBotBubble(index)
          ? {
              groupedWithPrevious: isBotBubble(index - 1),
              groupedWithNext: isBotBubble(index + 1),
              continuesSteer: false,
            }
          : message === undefined
            ? ungrouped
            : resolveUserMessageGrouping(
                message,
                index - 1 === options.setupAnchorIndex || endsAboveQueue(index - 1)
                  ? undefined
                  : groupingMessage(index - 1),
                index === options.setupAnchorIndex || endsAboveQueue(index)
                  ? undefined
                  : groupingMessage(index + 1),
              );
      const previous = rows.get(entry);
      if (
        previous?.messageGrouping.groupedWithPrevious === grouping.groupedWithPrevious &&
        previous.messageGrouping.groupedWithNext === grouping.groupedWithNext &&
        previous.messageGrouping.continuesSteer === grouping.continuesSteer
      )
        return previous;
      const row = { ...entry, messageGrouping: grouping };
      rows.set(entry, row);
      return row;
    });
  };
}

/** Waiting guest messages go after the transcript, oldest first. */
export function appendGuestPendingMessages(
  presentedFeed: ReadonlyArray<PendingThreadFeedEntry>,
  share: ThreadGuestShare | null,
): ReadonlyArray<ThreadFeedRow> {
  const pending = share?.messages.filter((message) => message.status === "pending") ?? [];
  if (share === null || pending.length === 0) return presentedFeed;
  const guestName = share.guestName ?? "Guest";
  return [
    ...presentedFeed,
    ...pending.map((message): GuestPendingFeedEntry => ({
      type: "guest-pending",
      id: `guest-pending:${message.id}`,
      createdAt: message.submittedAt,
      guestName,
      message,
    })),
  ];
}

export function appendPendingThreadMessages(
  presentedFeed: ReadonlyArray<ThreadFeedEntry>,
  feed: ReadonlyArray<ThreadFeedEntry>,
  queuedMessages: ReadonlyArray<QueuedThreadMessage>,
): ReadonlyArray<PendingThreadFeedEntry> {
  if (queuedMessages.length === 0) return presentedFeed;
  const deliveredIds = new Set(
    feed.flatMap((entry) => (entry.type === "message" ? [entry.message.id] : [])),
  );
  return [
    ...presentedFeed.map((entry): PendingThreadFeedEntry => {
      const pendingMessage = queuedMessages.find(
        (message) => message.creation !== undefined && message.messageId === entry.id,
      );
      return pendingMessage ? { ...entry, pendingMessage, acknowledged: false } : entry;
    }),
    ...queuedMessages
      .filter((message) => !deliveredIds.has(message.messageId))
      .map((pendingMessage): PendingThreadFeedEntry => ({
        type: "message",
        id: pendingMessage.messageId,
        createdAt: pendingMessage.createdAt,
        pendingMessage,
        message: {
          id: pendingMessage.messageId,
          role: "user",
          // What the server will echo; the draft's own text would redraw the bubble on delivery.
          ...serializeComposerMessageForServer(pendingMessage.text, pendingMessage.context),
          attachments: [],
          createdAt: pendingMessage.createdAt,
          updatedAt: pendingMessage.createdAt,
          runId: null,
          streaming: false,
          visibility: "local",
          sourceThreadId: pendingMessage.threadId,
        },
      })),
  ];
}

type QueuedConversationMessage = NonNullable<QueuedThreadRun["message"]>;
const queuedRunRows = new WeakMap<QueuedConversationMessage, PendingThreadFeedEntry>();

function queuedRunRow(message: QueuedConversationMessage): PendingThreadFeedEntry {
  const cached = queuedRunRows.get(message);
  if (cached) return cached;
  const createdAt = DateTime.formatIso(message.createdAt);
  const row: PendingThreadFeedEntry = {
    type: "message",
    id: message.id,
    createdAt,
    queued: true,
    message: {
      id: message.id,
      role: "user",
      text: message.text,
      attachments: message.attachments,
      ...(message.context ? { context: message.context } : {}),
      createdAt,
      updatedAt: DateTime.formatIso(message.updatedAt),
      runId: message.runId,
      streaming: false,
      visibility: "local",
      sourceThreadId: message.threadId,
    },
  };
  queuedRunRows.set(message, row);
  return row;
}

export type ThreadFeedQueue = Pick<ThreadQueueWorkflowState, "queuedRuns" | "queuesFollowUps">;

/**
 * Keeps the user's own queued messages in a bot's conversation, where they were sent, until their
 * turn starts and the timeline holds them. A send that joins the queue lands after them; any other
 * send goes ahead of them, so it never changes places when the server confirms it.
 */
export function insertQueuedRunMessages(
  rows: ReadonlyArray<PendingThreadFeedEntry>,
  feed: ReadonlyArray<ThreadFeedEntry>,
  queue: ThreadFeedQueue | undefined,
): ReadonlyArray<PendingThreadFeedEntry> {
  if (queue === undefined || queue.queuedRuns.length === 0) return rows;
  const shownIds = new Set<string>([...rows, ...feed].map((entry) => entry.id));
  const queued = queue.queuedRuns.flatMap(({ message }) =>
    message?.createdBy === "user" &&
    !shownIds.has(message.id) &&
    // The conversation hides both once they run.
    message.context?.call === undefined &&
    !isCompactionCommandMessage(message) &&
    resolveUserMessagePresentation(message).attribution === null
      ? [queuedRunRow(message)]
      : [],
  );
  if (queued.length === 0) return rows;
  const joining = rows.findIndex(
    ({ pendingMessage }) =>
      pendingMessage !== undefined &&
      (queue.queuesFollowUps || pendingMessage.dispatchMode === "queue"),
  );
  const at = joining === -1 ? rows.length : joining;
  return [...rows.slice(0, at), ...queued, ...rows.slice(at)];
}

/**
 * Messages the server accepted but has not projected yet. A new thread's first message stays
 * anchored until the server's copy loads, and keeps its local attachments so its media does
 * not drop out of the feed in between.
 */
export function appendAcceptedThreadMessages(
  feed: ReadonlyArray<ThreadFeedEntry>,
  acknowledged: ReadonlyArray<QueuedThreadMessage>,
  creation: QueuedThreadMessage | null,
): ReadonlyArray<PendingThreadFeedEntry> {
  const accepted = creation === null ? acknowledged : [...acknowledged, creation];
  if (accepted.length === 0) return feed;
  return appendPendingThreadMessages(feed, feed, accepted).map((entry) =>
    entry.pendingMessage ? { ...entry, acknowledged: true } : entry,
  );
}

export function isCompactionCommandFeedEntry(entry: PendingThreadFeedEntry): boolean {
  return (
    entry.type === "message" &&
    entry.pendingMessage === undefined &&
    isCompactionCommandMessage(entry.message)
  );
}
