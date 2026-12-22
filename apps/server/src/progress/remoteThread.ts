/** Reads a thread on a T3 server through the bot's connector, as the bot's own tools would. */
import { type ConnectorError, ThreadId } from "@t3tools/contracts";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { ConnectorToolCall } from "../connectors/connectorMcp.ts";
import type { ProgressSighting, TrackedProgress } from "./progressRules.ts";

type Call = (tool: ConnectorToolCall) => Effect.Effect<unknown, ConnectorError>;

/** Only what a sighting needs; servers of other versions add and lack fields. */
const ThreadRead = Schema.Struct({
  thread: Schema.Struct({
    title: Schema.optional(Schema.String),
    status: Schema.String,
    updatedAt: Schema.String,
    pendingRequestCount: Schema.optional(Schema.Finite),
    pendingBackgroundTasks: Schema.optional(
      Schema.Array(
        Schema.Struct({
          kind: Schema.Literals(["subagent", "command", "monitor", "background_task"]),
          awaited: Schema.optional(Schema.Literal(true)),
        }),
      ),
    ),
  }),
  items: Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.NullOr(Schema.String) })),
});
const decodeRead = Schema.decodeUnknownOption(ThreadRead);
const decodeWait = Schema.decodeUnknownOption(Schema.Struct({ timedOut: Schema.Boolean }));
const decodeRequests = Schema.decodeUnknownOption(
  Schema.Struct({ requestIds: Schema.Array(Schema.String) }),
);
const decodeRequest = Schema.decodeUnknownOption(
  Schema.Struct({
    questions: Schema.Array(
      Schema.Struct({
        question: Schema.String,
        options: Schema.optional(Schema.Array(Schema.Struct({ label: Schema.String }))),
      }),
    ),
  }),
);

const ENDED: Readonly<Record<string, "done" | "failed" | "stopped">> = {
  completed: "done",
  failed: "failed",
  cancelled: "stopped",
  interrupted: "stopped",
  rolled_back: "stopped",
};

/** What `*_thread_wait` and `*_thread_read` say of a thread whose turn ended. */
export const endedState = (status: string) => ENDED[status] ?? null;

const REMOTE_THREAD_TOOL =
  /^(?:mcp__)?(?<server>.+?)(?:__|\.)(?:t3|boops)_thread_(?<verb>launch|send|wait|read)$/;

/** A bot's call to another T3 server's thread tools, or null for any other tool. */
export function remoteThreadCall(toolName: string) {
  const groups = REMOTE_THREAD_TOOL.exec(toolName)?.groups;
  return groups === undefined || groups.server === "boops"
    ? null
    : { server: groups.server!, verb: groups.verb as "launch" | "send" | "wait" | "read" };
}

export const readRemoteThread = Effect.fn("progress.readRemoteThread")(function* (input: {
  readonly call: Call;
  readonly tracked: TrackedProgress;
  readonly threadId: ThreadId;
  readonly environmentId: string | undefined;
  readonly now: string;
}) {
  const target = {
    threadId: input.threadId,
    ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
  };
  // T3 Code names its tools `t3_*`; Boops, which is built from it, `boops_*`.
  for (const prefix of ["t3", "boops"]) {
    const ask = (tool: string, args: Readonly<Record<string, unknown>>) =>
      input.call({ name: `${prefix}_${tool}`, arguments: { ...target, ...args } });
    const read = decodeRead(yield* ask("thread_read", { limit: 6, maxCharsPerItem: 600 }));
    if (Option.isNone(read)) continue;
    const { thread, items } = read.value;
    const line = items.findLast((item) => item.type === "assistant_message" && item.text)?.text;
    const seen = {
      line: line ?? null,
      activeAt: thread.updatedAt,
      ...(thread.title === undefined ? {} : { title: thread.title }),
    };
    if ((thread.pendingRequestCount ?? 0) > 0) {
      const listed = decodeRequests(yield* ask("pending_request", { action: "list" }));
      const id = Option.getOrUndefined(listed)?.requestIds[0];
      // Approvals are not listed, but wait on a person all the same.
      const questions =
        id === undefined
          ? Option.none()
          : decodeRequest(yield* ask("pending_request", { action: "read", requestId: id }));
      const question = Option.getOrUndefined(questions)?.questions[0];
      const before = input.tracked.question;
      const questionId = id ?? "approval";
      return {
        ...seen,
        state: "working",
        question: {
          id: questionId,
          since: before?.id === questionId ? before.since : input.now,
          text: question?.question ?? null,
          choices: question?.options?.map((option) => option.label) ?? [],
        },
      } satisfies ProgressSighting;
    }
    const ended = endedState(thread.status);
    if (ended === null) return { ...seen, state: "working" } satisfies ProgressSighting;
    // A turn can end while the thread still waits on work of its own.
    const busy =
      thread.pendingBackgroundTasks === undefined
        ? Option.getOrUndefined(
            decodeWait(
              yield* ask("thread_wait", { timeoutMs: 1, untilDelegatedWorkSettled: true }),
            ),
          )?.timedOut === true
        : backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks);
    return { ...seen, state: busy ? "working" : ended } satisfies ProgressSighting;
  }
  return null;
});
