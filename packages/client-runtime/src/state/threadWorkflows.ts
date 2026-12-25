import {
  type ChatAttachment,
  isCompactionCommandMessage,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2ProviderCapabilities,
  TurnItemId,
} from "@t3tools/contracts";
import { copySorted } from "@t3tools/shared/Array";

import type { ThreadStructure } from "./models.ts";

type Projection = ThreadStructure;
type Run = Projection["runs"][number];
type Message = Projection["messages"][number];
type ProviderSession = Projection["providerSessions"][number];

const ACTIVE_RUN_STATUSES = new Set<Run["status"]>(["preparing", "starting", "running", "waiting"]);
const MERGE_BACK_RUN_STATUSES = new Set<Run["status"]>(["waiting", "completed"]);
const MERGE_BACK_BLOCKING_RUN_STATUSES = new Set<Run["status"]>([
  "preparing",
  "starting",
  "running",
]);

export interface QueuedThreadRun {
  readonly run: Run;
  readonly text: string;
  readonly attachments: ReadonlyArray<ChatAttachment>;
  readonly messageId: Message["id"];
  readonly context?: Message["context"];
  /** Carries the attribution a sent message shows: automation, agent sender, or guest. */
  readonly message?: Message;
}

export interface ThreadQueueWorkflowState {
  readonly activeRun: Run | null;
  readonly queuedRuns: ReadonlyArray<QueuedThreadRun>;
  readonly isHeld: boolean;
  readonly canPromoteToSteer: boolean;
  /** The active run takes no message mid-turn, so the server queues whatever is sent now. */
  readonly queuesFollowUps: boolean;
  /** The active run is a compaction, so promoting a queued message stops it instead of steering. */
  readonly promoteSkipsCompaction: boolean;
  readonly canSendNow: boolean;
}

export function resolveActiveThreadRun(projection: Pick<Projection, "runs">): Run | null {
  return projection.runs.findLast((run) => ACTIVE_RUN_STATUSES.has(run.status)) ?? null;
}

/**
 * A successfully finished provider turn remains in `waiting` while its
 * checkpoint is captured. Keep that newest turn available for merge-back
 * instead of falling through to an older fully checkpointed run.
 */
export function resolveLatestMergeBackRun(projection: Projection): Run | null {
  const latestProviderFinishedRun = projection.runs.reduce<Run | null>(
    (latest, run) =>
      MERGE_BACK_RUN_STATUSES.has(run.status) && (latest === null || run.ordinal > latest.ordinal)
        ? run
        : latest,
    null,
  );
  if (latestProviderFinishedRun === null) return null;

  const hasNewerActiveRun = projection.runs.some(
    (run) =>
      run.ordinal > latestProviderFinishedRun.ordinal &&
      MERGE_BACK_BLOCKING_RUN_STATUSES.has(run.status),
  );
  return hasNewerActiveRun ? null : latestProviderFinishedRun;
}

function resolveThreadProviderSession(projection: Projection): ProviderSession | null {
  const activeRun = resolveActiveThreadRun(projection);
  const providerThreadId = activeRun?.providerThreadId ?? projection.thread.activeProviderThreadId;
  const activeProviderThread =
    providerThreadId === null
      ? null
      : (projection.providerThreads.find((thread) => thread.id === providerThreadId) ?? null);
  const attachedProviderThread =
    activeProviderThread ??
    projection.providerThreads.find(
      (thread) => thread.appThreadId === projection.thread.id && thread.providerSessionId !== null,
    ) ??
    null;
  const sessionId = attachedProviderThread?.providerSessionId ?? null;
  if (sessionId !== null) {
    return projection.providerSessions.find((session) => session.id === sessionId) ?? null;
  }
  return (
    projection.providerSessions.findLast(
      (session) => session.status !== "stopped" && session.status !== "error",
    ) ?? null
  );
}

export function threadSupportsProviderHandoff(projection: Projection | null | undefined): boolean {
  if (projection == null) return false;
  const session = resolveThreadProviderSession(projection);
  if (session !== null) {
    return session.capabilities.sessions.supportsProviderSwitchingViaHandoff;
  }
  if (resolveActiveThreadRun(projection) !== null) return false;
  if (projection.thread.historyOrigin === "v1_import" || projection.runs.length === 0) return true;

  // Detaching a stopped session removes it from the projection, but its native
  // provider thread remains available for the next turn's portable handoff.
  return projection.providerThreads.some(
    (thread) =>
      thread.id === projection.thread.activeProviderThreadId &&
      thread.appThreadId === projection.thread.id &&
      thread.providerInstanceId === projection.thread.modelSelection.instanceId &&
      thread.nativeThreadRef !== null,
  );
}

/**
 * A message the user sent that waits only for the agent to listen again, for example while it
 * compacts. It reads as sent. A stopped queue delivers nothing by itself, so a held one does not.
 */
function runWaitsForDelivery(run: Run): boolean {
  return run.status === "queued" && run.deliverWhenReady === true && run.queueHeld !== true;
}

function inQueueOrder(runs: ReadonlyArray<Run>): ReadonlyArray<Run> {
  return copySorted(
    runs,
    (left, right) =>
      (left.queuePosition ?? left.ordinal) - (right.queuePosition ?? right.ordinal) ||
      left.ordinal - right.ordinal,
  );
}

export function getUserQueuedThreadRuns(
  projection: Pick<Projection, "runs" | "messages">,
): ReadonlyArray<Run> {
  const internalMessageIds = new Set(
    projection.messages
      .filter(
        (message) =>
          message.delegatedCompletion !== undefined ||
          message.notification !== undefined ||
          (message.sessionRollover !== undefined && message.createdBy === "system"),
      )
      .map((message) => message.id),
  );
  return projection.runs.filter(
    (run) =>
      run.status === "queued" &&
      !runWaitsForDelivery(run) &&
      !internalMessageIds.has(run.userMessageId),
  );
}

const waitingMessageRows = new WeakMap<Message, OrchestrationV2ProjectedTurnItem>();

/** Kept while its place is the same, so text streaming above it does not redraw the timeline. */
function waitingMessageRow(
  run: Run,
  message: Message,
  position: number,
): OrchestrationV2ProjectedTurnItem {
  const cached = waitingMessageRows.get(message);
  if (cached?.position === position) return cached;
  const item: OrchestrationV2ProjectedTurnItem["item"] = {
    id: TurnItemId.make(`waiting-message:${message.id}`),
    threadId: run.threadId,
    runId: run.id,
    nodeId: run.rootNodeId,
    providerThreadId: run.providerThreadId,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: run.ordinal * 100,
    status: "completed",
    title: null,
    startedAt: run.requestedAt,
    completedAt: run.requestedAt,
    updatedAt: run.requestedAt,
    type: "user_message",
    messageId: message.id,
    inputIntent: "turn_start",
    text: message.text,
    attachments: message.attachments,
    ...(message.context === undefined ? {} : { context: message.context }),
    createdBy: message.createdBy,
    creationSource: message.creationSource,
  };
  const row: OrchestrationV2ProjectedTurnItem = {
    position,
    visibility: "local",
    sourceThreadId: item.threadId,
    sourceItemId: item.id,
    item,
  };
  waitingMessageRows.set(message, row);
  return row;
}

/** Ends the timeline with the messages that wait for the agent, as the sent messages they are. */
export function createWaitingMessageProjector() {
  let previous: {
    readonly runs: Projection["runs"];
    readonly messages: Projection["messages"];
    readonly rows: ReadonlyArray<unknown>;
    readonly result: ReadonlyArray<unknown>;
  } | null = null;
  return <Row>(
    projection: Pick<Projection, "runs" | "messages">,
    rows: ReadonlyArray<Row | OrchestrationV2ProjectedTurnItem>,
  ): ReadonlyArray<Row | OrchestrationV2ProjectedTurnItem> => {
    const waiting = projection.runs.filter(runWaitsForDelivery);
    if (waiting.length === 0) {
      previous = null;
      return rows;
    }
    if (
      previous !== null &&
      previous.runs === projection.runs &&
      previous.messages === projection.messages &&
      previous.rows === rows
    ) {
      return previous.result as ReadonlyArray<Row | OrchestrationV2ProjectedTurnItem>;
    }
    const messages = new Map(projection.messages.map((message) => [message.id, message]));
    const result = [...rows];
    for (const run of inQueueOrder(waiting)) {
      const message = messages.get(run.userMessageId);
      if (message !== undefined) result.push(waitingMessageRow(run, message, result.length));
    }
    previous = { runs: projection.runs, messages: projection.messages, rows, result };
    return result;
  };
}

export function deriveThreadQueueWorkflowState(projection: Projection): ThreadQueueWorkflowState {
  const activeRun = resolveActiveThreadRun(projection);
  const session = resolveThreadProviderSession(projection);
  const capabilities = session?.capabilities.turns;
  const activeMessage = projection.messages.find(
    (message) => message.id === activeRun?.userMessageId,
  );
  const promoteSkipsCompaction =
    activeMessage !== undefined && isCompactionCommandMessage(activeMessage);
  const hasSteerableProviderTurn =
    activeRun?.status === "running" &&
    activeRun.activeAttemptId !== null &&
    projection.providerTurns.some(
      (turn) => turn.runAttemptId === activeRun.activeAttemptId && turn.status === "running",
    );
  const queuedRuns = inQueueOrder(getUserQueuedThreadRuns(projection)).map((run) => {
    const message = projection.messages.find((candidate) => candidate.id === run.userMessageId);
    return {
      run,
      // A queued guest message shows the guest's words; the agent still gets the attributed text.
      text: message?.context?.guest?.text ?? message?.text ?? "Queued message",
      attachments: message?.attachments ?? [],
      messageId: run.userMessageId,
      ...(message?.context ? { context: message.context } : {}),
      ...(message ? { message } : {}),
    };
  });

  return {
    activeRun,
    queuedRuns,
    isHeld: projection.runs.some((run) => run.status === "queued" && run.queueHeld === true),
    canSendNow:
      activeRun === null &&
      projection.thread.archivedAt == null &&
      projection.thread.deletedAt == null,
    canPromoteToSteer:
      promoteSkipsCompaction ||
      (hasSteerableProviderTurn &&
        (capabilities?.supportsActiveSteering === true ||
          capabilities?.supportsSteeringByInterruptRestart === true)),
    queuesFollowUps: activeRun !== null && capabilities?.supportsActiveSteering !== true,
    promoteSkipsCompaction,
  };
}

export function canForkProjectedAssistantItem(input: {
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly capabilities?: OrchestrationV2ProviderCapabilities | undefined;
}): boolean {
  const item = input.projectedItem.item;
  if (item.type !== "assistant_message" || item.runId === null || item.status !== "completed") {
    return false;
  }
  if (input.capabilities === undefined) {
    // Historical and inherited rows may outlive their provider-session record.
    // Keep the portable server-side fallback available when capability evidence
    // is absent; a known incapable provider is rejected below.
    return true;
  }
  const capabilities = input.capabilities;
  const canForkNatively =
    capabilities.threads.canForkThread &&
    capabilities.threads.canForkFromTurn &&
    capabilities.identity.nativeThreadIds === "strong";
  return canForkNatively || capabilities.context.supportsFullThreadHandoff;
}

export function canDetachThreadProviderSession(projection: Projection): boolean {
  const session = resolveThreadProviderSession(projection);
  return session !== null && session.status !== "stopped" && session.status !== "error";
}
