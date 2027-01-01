import type {
  MessageId,
  OrchestrationV2ConversationMessage,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ChatThreadStore from "../chatChannels/ChatThreadStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";

export class BotTurnTrustError extends Schema.TaggedError<BotTurnTrustError>()(
  "BotTurnTrustError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Could not check what this turn may do.";
  }
}

const toTrustError = (cause: unknown) => new BotTurnTrustError({ cause });

// Helpers nest a few levels at most; a longer chain counts as confined rather than being walked.
const MAX_DEPTH = 8;
/** How many turns a wake-up is followed back through for the one that asked for the work. */
const MAX_TRAIL = 20;

/**
 * Why a turn may act for someone other than the user. The first two hold for everything the bot
 * does, because its chats, routines and notes feed each other: a chat can ask for a routine.
 */
export type Confinement = "home-folder" | "outside-chat" | "message";

export interface BotTurn {
  readonly confinedBy: Confinement | null;
  /** The messages the turn is working on. */
  readonly messageIds: ReadonlyArray<MessageId>;
}

/**
 * Whether a bot's current turn is confined. Messages between bots carry the answer on, so passing
 * a request through another bot does not shed it.
 */
export class BotTurnTrust extends Context.Service<
  BotTurnTrust,
  { readonly currentTurn: (threadId: ThreadId) => Effect.Effect<BotTurn, BotTurnTrustError> }
>()("boops/bots/BotTurnTrust") {}

/** A turn T3 Code started itself when background work ended; it says nothing about who asked. */
const isWakeUp = (message: OrchestrationV2ConversationMessage) =>
  message.notification !== undefined || message.delegatedCompletion !== undefined;

const make = Effect.gen(function* () {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const chats = yield* ChatThreadStore.ChatThreadStore;

  const botConfinement = Effect.fn("BotTurnTrust.botConfinement")(
    function* (projectId: ProjectId) {
      const project = yield* projects.getById(projectId);
      if (Option.isNone(project) || project.value.autonomy === "home-folder") return "home-folder";
      return (yield* chats.isInChats(projectId)) ? "outside-chat" : null;
    },
    Effect.mapError((cause) => new BotTurnTrustError({ cause })),
  );

  /**
   * The messages a thread's turn works on, `asOf` a moment or now. A wake-up leads back to the
   * turns that asked for the work; `lost` when that trail is too long to follow.
   */
  const workingOn = Effect.fn("BotTurnTrust.workingOn")(function* (
    threadId: ThreadId,
    asOf: DateTime.Utc | null,
  ) {
    const { runs } = yield* threads.getThreadRecords(threadId, ["runs"]);
    const newestFirst = runs.toSorted((a, b) => b.ordinal - a.ordinal);
    const start =
      asOf === null
        ? (newestFirst.find(ThreadManagementService.isActiveRun) ?? newestFirst[0])
        : newestFirst.find((run) => {
            const began =
              run.startedAt ?? (ThreadManagementService.isActiveRun(run) ? run.requestedAt : null);
            return began !== null && DateTime.isLessThanOrEqualTo(began, asOf);
          });
    const found: Array<OrchestrationV2ConversationMessage> = [];
    const trail = new Set(start === undefined ? [] : [start.id]);
    for (const runId of trail) {
      if (trail.size > MAX_TRAIL) return { messages: found, lost: true };
      const { messages } = yield* threads.getThreadRecords(threadId, ["messages"], {
        messageRunIds: [runId],
        messageRoles: ["user"],
      });
      found.push(...messages);
      if (messages.some((message) => !isWakeUp(message))) continue;
      const askedBy = messages.flatMap((message) => message.delegatedCompletion?.parentRunId ?? []);
      const before = newestFirst[newestFirst.findIndex((run) => run.id === runId) + 1];
      for (const earlier of askedBy.length > 0
        ? askedBy
        : before === undefined
          ? []
          : [before.id]) {
        trail.add(earlier);
      }
    }
    return { messages: found, lost: false };
  });

  const look = Effect.fn("BotTurnTrust.look")(function* (
    threadId: ThreadId,
    asOf: DateTime.Utc | null,
    depth: number,
  ): Effect.fn.Return<BotTurn, BotTurnTrustError> {
    const thread = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(toTrustError));
    if (thread === null || depth > MAX_DEPTH) return { confinedBy: "message", messageIds: [] };
    const { messages, lost } = yield* workingOn(threadId, asOf).pipe(Effect.mapError(toTrustError));
    const messageIds = messages.map((message) => message.id);
    const bot = yield* botConfinement(thread.projectId);
    if (bot !== null) return { confinedBy: bot, messageIds };
    // A chat the bot has left is still words from outside.
    if (
      Option.isSome(yield* chats.chatOf(threadId).pipe(Effect.mapError(toTrustError))) ||
      messages.some((message) => message.context?.chat !== undefined)
    ) {
      return { confinedBy: "outside-chat", messageIds };
    }
    if (lost || messages.some((message) => message.context?.bot?.confined === true)) {
      return { confinedBy: "message", messageIds };
    }
    // Judged as they were when they asked: a helper usually outlives the turn that started it.
    // A message between bots carries its sender's answer already.
    const sources = [
      { threadId: thread.lineage.parentThreadId, asOf: thread.createdAt },
      ...messages
        .filter((message) => message.context?.bot === undefined)
        .map((message) => ({ threadId: message.senderThreadId, asOf: message.createdAt })),
    ];
    for (const source of sources) {
      if (source.threadId == null || source.threadId === threadId) continue;
      const { confinedBy } = yield* look(source.threadId, source.asOf, depth + 1);
      if (confinedBy !== null) return { confinedBy: "message", messageIds };
    }
    return { confinedBy: null, messageIds };
  });

  return BotTurnTrust.of({
    currentTurn: Effect.fn("BotTurnTrust.currentTurn")((threadId) => look(threadId, null, 0)),
  });
});

export const layer = Layer.effect(BotTurnTrust, make);
