import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NodeId,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const PROGRESS_TOOL_NAME = "progress";

/** Open items one bot may track itself; work Boops found on its own does not count. */
export const PROGRESS_MAX_OPEN_PER_BOT = 8;
export const PROGRESS_MAX_STEPS = 8;

export const ProgressItemId = TrimmedNonEmptyString.check(Schema.isMaxLength(64)).pipe(
  Schema.brand("ProgressItemId"),
);
export type ProgressItemId = typeof ProgressItemId.Type;

/** The bot's own name for an item, so posting the same key again updates it. */
export const ProgressKey = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9][a-z0-9_-]*$/),
).annotate({ description: "Lowercase letters, digits, - and _." });
export type ProgressKey = typeof ProgressKey.Type;

const PROGRESS_OPEN_STATES = ["working", "waiting", "needs-you"] as const;

/** `waiting` is on something else, such as a delivery; `needs-you` is on the user. */
export const ProgressState = Schema.Literals([
  ...PROGRESS_OPEN_STATES,
  "done",
  "failed",
  "stopped",
]);
export type ProgressState = typeof ProgressState.Type;

export const isProgressOpen = (state: ProgressState) =>
  (PROGRESS_OPEN_STATES as ReadonlyArray<ProgressState>).includes(state);

export const ProgressTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(100));
export const ProgressNote = Schema.String.check(Schema.isMaxLength(240));
export const ProgressSteps = Schema.Array(
  TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
).check(Schema.isMaxLength(PROGRESS_MAX_STEPS));

export const ProgressChoices = Schema.Array(
  TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
).check(Schema.isMaxLength(6));

/** Where Boops reads the item's state from, so no turn is spent on keeping it current. */
export const ProgressFollows = Schema.Union([
  /** A helper; null while it runs on a linked environment. */
  Schema.Struct({
    type: Schema.Literal("task"),
    taskId: NodeId,
    threadId: Schema.NullOr(ThreadId),
  }),
  /** A thread here; with `runId`, just that turn. */
  Schema.Struct({
    type: Schema.Literal("thread"),
    threadId: ThreadId,
    runId: Schema.optional(RunId),
  }),
  /** A background command or monitor a thread started. */
  Schema.Struct({
    type: Schema.Literal("background"),
    threadId: ThreadId,
    taskId: TrimmedNonEmptyString,
  }),
  /** A thread on a T3 server the bot reaches through a connector. */
  Schema.Struct({
    type: Schema.Literal("remote-thread"),
    server: TrimmedNonEmptyString,
    threadId: ThreadId,
    /** The environment linked to that server which runs it, when it is not the server's own. */
    environmentId: Schema.optional(TrimmedNonEmptyString),
    link: Schema.optional(Schema.String),
  }),
  /** A program that reports by writing the item's status file. */
  Schema.Struct({ type: Schema.Literal("script") }),
]);
export type ProgressFollows = typeof ProgressFollows.Type;

/** One piece of work in flight, or just ended. */
export const ProgressItem = Schema.Struct({
  id: ProgressItemId,
  projectId: ProjectId,
  /** Where the user hears about the work and answers it; null for the bot's main conversation. */
  conversationId: Schema.NullOr(ThreadId),
  key: ProgressKey,
  title: ProgressTitle,
  state: ProgressState,
  /** The latest status in one line; once ended, the result. */
  note: Schema.NullOr(ProgressNote),
  /** Likely answers while it needs the user; they can always type their own. */
  choices: ProgressChoices,
  steps: ProgressSteps,
  /** The current step, counted from 1. */
  step: Schema.NullOr(PositiveInt),
  count: Schema.NullOr(Schema.Struct({ done: Schema.Finite, total: Schema.Finite })),
  eta: Schema.NullOr(IsoDateTime),
  /** The first time the bot promised, kept so a slip shows; null when `eta` is Boops' own guess. */
  firstEta: Schema.NullOr(IsoDateTime),
  follows: Schema.NullOr(ProgressFollows),
  startedAt: IsoDateTime,
  /** The last sign of life: the followed work's own activity, else the bot's last update. */
  activeAt: IsoDateTime,
  updatedAt: IsoDateTime,
  endedAt: Schema.NullOr(IsoDateTime),
});
export type ProgressItem = typeof ProgressItem.Type;

/** Every bot's open items, those that finished minutes ago, and recent failures. */
export const ProgressSnapshot = Schema.Struct({ items: Schema.Array(ProgressItem) });
export type ProgressSnapshot = typeof ProgressSnapshot.Type;

/** The user hides an item or brings it back. The work itself goes on. */
export const ProgressHideInput = Schema.Struct({ itemId: ProgressItemId, hidden: Schema.Boolean });
export type ProgressHideInput = typeof ProgressHideInput.Type;

/** The user answers work that needs them; the answer goes to the bot in its conversation. */
export const ProgressAnswerInput = Schema.Struct({
  itemId: ProgressItemId,
  text: TrimmedNonEmptyString.check(Schema.isMaxLength(2_000)),
});
export type ProgressAnswerInput = typeof ProgressAnswerInput.Type;

export class ProgressError extends Schema.TaggedError<ProgressError>()("ProgressError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {}
