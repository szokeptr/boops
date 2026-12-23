/**
 * Keeps progress items current without spending a turn: finds work that has run for a while, reads
 * how it goes from what Boops already records, and wakes a bot when work on another server ends.
 */
import {
  botHeartbeatThreadId,
  CommandId,
  ConnectorError,
  isOrchestrationV2WorkActive,
  isProgressOpen,
  MessageId,
  NodeId,
  type OrchestrationProjectShell,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2PendingBackgroundTask,
  type OrchestrationV2ThreadShell,
  type ProgressFollows,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import { isBot } from "../bots/botFamily.ts";
import { toolResultValue } from "../connectors/connectorMcp.ts";
import * as Connectors from "../connectors/Connectors.ts";
import { homeFeedThreadId } from "../homeFeed/HomeFeed.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import { forkParked } from "../serverActivation.ts";
import * as Progress from "./Progress.ts";
import * as ProgressChecks from "./ProgressChecks.ts";
import {
  applyCheck,
  applyCheckAlive,
  applyReport,
  applySighting,
  helperParts,
  progressHidesAt,
  progressLeavesAt,
  progressNote,
  PROGRESS_SHOW_AFTER_MS,
  type ProgressSighting,
  readStatus,
  STATUS_MAX_BYTES,
  type TrackedProgress,
  UNNAMED_WORK,
} from "./progressRules.ts";
import { endedState, readRemoteThread, remoteThreadCall } from "./remoteThread.ts";

const SWEEP_EVERY_MS = 15_000;
/** Each look is a few requests to someone's server, often across the internet. */
const REMOTE_EVERY_MS = 60_000;
/** Looks that find no such thread before Boops stops following it. */
const REMOTE_MISSES = 5;
const TITLE_MAX = 80;

export class ProgressWatcher extends Context.Service<
  ProgressWatcher,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    /** Learns from one event: a call to another server's threads, or background work. */
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
    /** Looks at everything on this machine once. */
    readonly sweep: Effect.Effect<void>;
    /** Looks at the work elsewhere that is due: threads on other servers, and what checks see. */
    readonly sweepRemote: Effect.Effect<void>;
  }
>()("boops/progress/ProgressWatcher") {}

interface ActiveRun {
  readonly run_id: string;
  readonly thread_id: string;
  readonly project_id: string;
  readonly title: string;
  readonly started_at: string | null;
  readonly parent_id: string | null;
  readonly relation: string | null;
  readonly asked_by: string | null;
  readonly asked: string | null;
}

interface ActiveHelper {
  readonly subagent_id: string;
  readonly parent_id: string;
  readonly child_thread_id: string | null;
  readonly project_id: string;
  readonly relation: string | null;
  readonly started_at: string | null;
  readonly title: string | null;
}

interface HelperState {
  readonly subagent_id: string;
  readonly status: string;
  readonly updated_at: string;
  readonly progress: string | null;
  readonly result: string | null;
}

const LaunchInput = Schema.Struct({
  threadId: Schema.optional(ThreadId),
  environmentId: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
});
const decodeCallInput = Schema.decodeUnknownOption(LaunchInput);
const decodeCallOutput = Schema.decodeUnknownOption(
  Schema.Struct({
    threadId: Schema.optional(ThreadId),
    link: Schema.optional(Schema.String),
    status: Schema.optional(Schema.String),
    timedOut: Schema.optional(Schema.Boolean),
    thread: Schema.optional(Schema.Struct({ status: Schema.String })),
  }),
);

const helperState = (status: string): ProgressSighting["state"] =>
  status === "completed" || status === "idle"
    ? "done"
    : status === "failed"
      ? "failed"
      : status === "cancelled" || status === "interrupted"
        ? "stopped"
        : "working";

const clip = (text: string) =>
  text.length <= TITLE_MAX ? text : `${text.slice(0, TITLE_MAX - 1).trimEnd()}…`;

/** What a conversation's own turn is about: what the user asked, in their words. */
function turnTitle(run: ActiveRun): string {
  if (run.thread_id.startsWith("routine:")) return run.title;
  const asked = run.asked_by === "user" ? progressNote(run.asked) : null;
  // Answers from Home and other relayed messages open with a tag in brackets.
  return asked === null || asked.startsWith("[") ? "Following up" : clip(asked);
}

/** What a bot reads when work of its own ends, or asks something, out of its sight. */
function wakeText({ item, question }: TrackedProgress, kind: "ended" | "question"): string {
  const said = item.note === null ? "" : `\n\nIt last said: ${item.note}`;
  const shown = `The user's progress list already shows it as ${item.state}.`;
  if (item.follows?.type !== "remote-thread") {
    if (kind === "question") {
      return `"${item.title}" (${item.key}) needs someone.${said}\n\n${shown} Settle it yourself when that follows from the task or what the user told you. Otherwise ask the user here. Boops keeps checking the work and tells you when it ends.`;
    }
    return `"${item.title}" (${item.key}) reported that it ended: ${item.state}.${said}\n\n${shown} Check the result if it matters, then tell the user what they need to know. If it failed and only the user can fix that, set it to needs-you with what you need from them as its note.`;
  }
  const { server, threadId, environmentId } = item.follows;
  const where = `threadId ${threadId}${environmentId === undefined ? "" : `, environmentId ${environmentId}`}, on the ${server} connector`;
  const asks = question?.text ? `asks: ${question.text}` : "waits on an answer.";
  return kind === "ended"
    ? `The thread "${item.title}" ended: ${item.state} (${where}).${said}\n\nRead what came of it with that server's thread_read tool, then tell the user what matters. ${shown} Do not watch the thread again.`
    : `The thread "${item.title}" ${asks}\n\nAnswer it with that server's pending_request tool, action respond (${where}, requestId ${question?.id}; action read shows its choices) when the answer follows from the task or what the user told you. Otherwise ask the user here, set ${item.key} to needs-you with the question as its note, and pass their answer on. You are told when the thread ends.`;
}

const assistantLine = (shell: OrchestrationV2ThreadShell | null) =>
  shell?.latestVisibleMessage?.role === "assistant" ? shell.latestVisibleMessage.text : null;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const progress = yield* Progress.Progress;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const connectors = yield* Connectors.Connectors;
  const checks = yield* ProgressChecks.ProgressChecks;
  const scheduler = yield* Scheduler.Scheduler;
  const fileSystem = yield* FileSystem.FileSystem;
  // Background commands a turn waits on, by thread and task, with when each was first seen. They
  // die with the server, so nothing needs to remember them past it.
  const background = new Map<
    ThreadId,
    ReadonlyMap<
      string,
      { readonly task: OrchestrationV2PendingBackgroundTask; readonly at: string }
    >
  >();
  const remoteLooks = new Map<string, { readonly at: number; readonly misses: number }>();
  let sweptAt = 0;

  const activeBots = projects
    .listShells()
    .pipe(
      Effect.map(
        (shells) =>
          new Map(
            shells.flatMap((shell) =>
              shell.archivedAt == null && isBot(shell) ? [[shell.id, shell] as const] : [],
            ),
          ),
      ),
    );

  const activeRuns = sql<ActiveRun>`
    SELECT r.run_id, r.thread_id, t.project_id, t.title,
      json_extract(r.payload_json, '$.startedAt') AS started_at,
      json_extract(t.payload_json, '$.lineage.parentThreadId') AS parent_id,
      json_extract(t.payload_json, '$.lineage.relationshipToParent') AS relation,
      json_extract(m.payload_json, '$.createdBy') AS asked_by,
      json_extract(m.payload_json, '$.text') AS asked
    FROM orchestration_v2_projection_runs r
    JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id
    LEFT JOIN orchestration_v2_projection_messages m
      ON m.message_id = json_extract(r.payload_json, '$.userMessageId')
    WHERE r.status IN ('preparing', 'starting', 'running', 'waiting') AND t.deleted_at IS NULL
  `.pipe(NodeSqliteClient.readOnly);

  const activeHelpers = sql<ActiveHelper>`
    SELECT s.subagent_id, s.thread_id AS parent_id, s.child_thread_id, t.project_id, s.started_at,
      json_extract(t.payload_json, '$.lineage.relationshipToParent') AS relation,
      COALESCE(json_extract(s.payload_json, '$.title'), json_extract(s.payload_json, '$.prompt')) AS title
    FROM orchestration_v2_projection_subagents s
    JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
    WHERE s.origin = 'app_owned' AND s.status IN ('pending', 'running', 'waiting')
      AND t.deleted_at IS NULL
  `.pipe(NodeSqliteClient.readOnly);

  /** Work running for long enough to show, that no item describes yet. */
  const findWork = Effect.fnUntraced(function* (
    bots: ReadonlyMap<ProjectId, OrchestrationProjectShell>,
    tracked: ReadonlyArray<TrackedProgress>,
    nowMs: number,
  ) {
    const [runs, helpers] = yield* Effect.all([activeRuns, activeHelpers]);
    const busy = new Set(runs.map((run) => run.thread_id));
    const shows = (work: { readonly project_id: string; readonly started_at: string | null }) =>
      bots.has(ProjectId.make(work.project_id)) &&
      work.started_at !== null &&
      nowMs - Date.parse(work.started_at) >= PROGRESS_SHOW_AFTER_MS;
    const found: Array<Progress.FoundWork> = [];
    for (const helper of helpers) {
      // A helper's own helpers are part of its work.
      if (!shows(helper) || helper.relation === "subagent") continue;
      found.push({
        projectId: ProjectId.make(helper.project_id),
        originThreadId: ThreadId.make(helper.parent_id),
        follows: {
          type: "task",
          taskId: NodeId.make(helper.subagent_id),
          threadId: helper.child_thread_id === null ? null : ThreadId.make(helper.child_thread_id),
        },
        title: clip(progressNote(helper.title) ?? "Helper"),
        startedAt: helper.started_at!,
      });
    }
    const helped = new Set(helpers.map((helper) => helper.child_thread_id));
    for (const run of runs) {
      const projectId = ProjectId.make(run.project_id);
      const threadId = ThreadId.make(run.thread_id);
      if (
        !shows(run) ||
        // Upkeep, not work anyone waits for.
        threadId === botHeartbeatThreadId(projectId) ||
        threadId === homeFeedThreadId(projectId) ||
        helped.has(threadId) ||
        // A provider's own subagent is part of its turn, until it outlives the turn.
        (run.relation === "subagent" && run.parent_id !== null && busy.has(run.parent_id)) ||
        // Waiting on its helper, which has an entry of its own.
        helpers.some((helper) => helper.parent_id === threadId) ||
        // The bot described this turn's work itself.
        tracked.some(
          ({ auto, item, originThreadId }) =>
            !auto &&
            originThreadId === threadId &&
            Date.parse(item.updatedAt) >= Date.parse(run.started_at!),
        )
      ) {
        continue;
      }
      found.push({
        projectId,
        originThreadId: threadId,
        follows: { type: "thread", threadId, runId: RunId.make(run.run_id) },
        title: run.relation === "subagent" ? clip(run.title) : turnTitle(run),
        startedAt: run.started_at!,
      });
    }
    for (const [threadId, tasks] of background) {
      const shell = yield* threads.getThreadShell(threadId);
      if (shell === null || !bots.has(shell.projectId)) continue;
      for (const { task, at } of tasks.values()) {
        if (nowMs - Date.parse(at) < PROGRESS_SHOW_AFTER_MS) continue;
        found.push({
          projectId: shell.projectId,
          originThreadId: threadId,
          follows: { type: "background", threadId, taskId: task.taskId },
          title: clip(progressNote(task.description ?? null) ?? "Background command"),
          startedAt: at,
        });
      }
    }
    return found;
  });

  /** The question or approval a thread here waits on, if any. */
  const questionOf = Effect.fnUntraced(function* (shell: OrchestrationV2ThreadShell | null) {
    const request = shell?.pendingRuntimeRequest;
    if (!shell || !request || request.blocking === false) return undefined;
    const { turnItems } = yield* threads.getThreadRecords(shell.id, ["turnItems"], {
      turnItemTypes: ["user_input_request", "approval_request"],
      turnItemStatuses: ["pending", "running", "waiting"],
    });
    const item = turnItems.find(
      (candidate) => "requestId" in candidate && candidate.requestId === request.id,
    );
    return {
      id: request.id,
      since: DateTime.formatIso(request.createdAt),
      ...(item?.type === "user_input_request"
        ? { choices: item.questions[0]?.options.map((option) => option.label) ?? [] }
        : {}),
      text:
        item?.type === "user_input_request"
          ? (item.questions[0]?.question ?? null)
          : item?.type === "approval_request"
            ? (item.prompt ?? item.reason ?? null)
            : null,
    };
  });

  const lookAtThread = Effect.fnUntraced(function* (threadId: ThreadId | null, now: string) {
    const shell = threadId === null ? null : yield* threads.getThreadShell(threadId);
    const question = yield* questionOf(shell);
    return {
      shell,
      seen: {
        line: assistantLine(shell),
        activeAt: shell === null ? now : DateTime.formatIso(shell.updatedAt),
        ...(question === undefined ? {} : { question }),
      },
    };
  });

  /** One look at work on this machine; null for work seen some other way. */
  const look = Effect.fnUntraced(function* (follows: ProgressFollows, now: string) {
    // Deleted work has stopped, whatever it was doing.
    const gone = { state: "stopped", line: null, activeAt: now } satisfies ProgressSighting;
    switch (follows.type) {
      case "task": {
        const [helper] = yield* sql<HelperState>`
          SELECT subagent_id, status, updated_at,
            json_extract(payload_json, '$.progress') AS progress,
            json_extract(payload_json, '$.result') AS result
          FROM orchestration_v2_projection_subagents WHERE subagent_id = ${follows.taskId}
        `.pipe(NodeSqliteClient.readOnly);
        if (helper === undefined) return gone;
        const state = helperState(helper.status);
        if (state !== "working") {
          return {
            state,
            line: helper.result,
            activeAt: helper.updated_at,
          } satisfies ProgressSighting;
        }
        const { shell, seen } = yield* lookAtThread(follows.threadId, now);
        return (
          shell === null
            ? { state, line: helper.progress, activeAt: helper.updated_at }
            : { ...seen, state, line: seen.line ?? helper.progress }
        ) satisfies ProgressSighting;
      }
      case "thread": {
        const { shell, seen } = yield* lookAtThread(follows.threadId, now);
        if (shell === null || shell.deletedAt !== null) return gone;
        if (follows.runId === undefined) {
          const over =
            shell.activeRunId === null &&
            shell.latestRunId !== null &&
            !backgroundWorkHoldsCompletion(shell.pendingBackgroundTasks ?? []);
          return {
            ...seen,
            state: (over ? endedState(shell.status) : null) ?? "working",
          } satisfies ProgressSighting;
        }
        const [run] = yield* sql<{ readonly status: string }>`
          SELECT status FROM orchestration_v2_projection_runs WHERE run_id = ${follows.runId}
        `.pipe(NodeSqliteClient.readOnly);
        return run === undefined
          ? gone
          : ({ ...seen, state: endedState(run.status) ?? "working" } satisfies ProgressSighting);
      }
      case "background": {
        const shell = yield* threads.getThreadShell(follows.threadId);
        const running = shell?.pendingBackgroundTasks?.some(
          (task) => task.taskId === follows.taskId,
        );
        if (running)
          return { state: "working", line: null, activeAt: now } satisfies ProgressSighting;
        const known = background.get(follows.threadId)?.get(follows.taskId)?.task;
        const [ended] = yield* sql<{ readonly status: string }>`
          SELECT status FROM orchestration_v2_projection_turn_items
          WHERE thread_id = ${follows.threadId} AND type IN ('command_execution', 'dynamic_tool')
            AND json_extract(payload_json, '$.nativeItemRef.nativeId')
              IN (${follows.taskId}, ${known?.nativeItemId ?? follows.taskId})
          ORDER BY ordinal DESC LIMIT 1
        `.pipe(NodeSqliteClient.readOnly);
        // Without a record of how it ended, "Done" would be a guess.
        return {
          state: (ended && endedState(ended.status)) ?? "stopped",
          line: null,
          activeAt: now,
        } satisfies ProgressSighting;
      }
      case "remote-thread":
      case "script":
        return null;
    }
  });

  /** Takes in the item's status file once a program has written it anew. */
  const readStatusFile = Effect.fnUntraced(function* (tracked: TrackedProgress, now: string) {
    const { item } = tracked;
    const file = yield* progress.statusFile(item);
    if (file === null) return;
    const info = yield* fileSystem.stat(file).pipe(Effect.option);
    if (Option.isNone(info) || info.value.type !== "File") return;
    if (Number(info.value.size) > STATUS_MAX_BYTES) return;
    const writtenAt = Option.match(info.value.mtime, {
      onNone: () => 0,
      onSome: (mtime) => mtime.getTime(),
    });
    // Left over from an earlier item with this key.
    if (writtenAt < Date.parse(item.startedAt) || writtenAt === tracked.reportAt) return;
    const status = readStatus(yield* fileSystem.readFileString(file));
    // Caught halfway through a write; the next look reads the whole of it.
    if (status === null) return;
    yield* progress.change(item.id, (current) => {
      // A program that writes is at work again, whatever held it up.
      const next = applyReport(current, { ...status, state: status.state ?? "working" }, now);
      const ended = next.item.state === "done" || next.item.state === "failed";
      return {
        ...next,
        reportAt: writtenAt,
        item: { ...next.item, follows: { type: "script" } },
        // Nobody else tells the bot: it ended its turn when the program was running.
        wake: ended ? { kind: "ended", ref: String(writtenAt) } : null,
      };
    });
  });

  const wakeBot = Effect.fnUntraced(function* (
    tracked: TrackedProgress,
    bot: OrchestrationProjectShell,
  ) {
    const { item, wake } = tracked;
    if (wake === null) return;
    const conversation =
      item.conversationId === null ? null : yield* threads.getThreadShell(item.conversationId);
    const target =
      conversation?.deletedAt === null && conversation.archivedAt === null
        ? conversation.id
        : (bot.mainThreadId ?? null);
    if (target === null) return;
    const ended = wake.kind === "ended";
    const outcome =
      item.state === "failed" ? "failed" : item.state === "stopped" ? "cancelled" : "completed";
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`progress-wake:${item.id}:${wake.kind}:${wake.ref}`),
      messageId: MessageId.make(`progress-wake:${item.id}:${wake.kind}:${wake.ref}`),
      threadId: target,
      text: wakeText(tracked, wake.kind),
      notification: {
        source: { kind: "background_task" },
        outcome: ended ? outcome : "updated",
        summary: `"${item.title}" ${
          !ended
            ? "has a question"
            : item.state === "failed"
              ? "failed"
              : item.state === "stopped"
                ? "was stopped"
                : "finished"
        }`,
      },
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "agent",
      creationSource: "server",
    });
    yield* progress.change(item.id, (current) =>
      current.wake?.ref === wake.ref ? { ...current, wake: null } : current,
    );
  });

  const quietly = <A, E>(what: string, effect: Effect.Effect<A, E>) =>
    effect.pipe(
      Effect.catchCause((cause) => Effect.logWarning(`Progress: ${what} failed`, { cause })),
    );

  const sweep = Effect.gen(function* () {
    const now = yield* DateTime.now;
    const nowMs = DateTime.toEpochMillis(now);
    const nowIso = DateTime.formatIso(now);
    const [bots, tracked] = yield* Effect.all([activeBots, progress.tracked]);
    for (const work of yield* findWork(bots, tracked, nowMs)) {
      const known = tracked.find(
        ({ item }) =>
          item.follows?.type === work.follows.type &&
          JSON.stringify(item.follows) === JSON.stringify(work.follows),
      );
      if (known === undefined || !isProgressOpen(known.item.state)) yield* progress.found(work);
    }
    const isPart = helperParts(tracked);
    const isDue = (time: number | null) => time !== null && time <= nowMs;
    for (const entry of tracked) {
      const { item } = entry;
      // Each change looks again: the work may have gone on since this sweep read it.
      if (isDue(progressLeavesAt(entry))) {
        yield* progress.change(item.id, (current) =>
          isDue(progressLeavesAt(current)) ? null : current,
        );
        continue;
      }
      // A part that ended stays part of its helper, also once the helper's own item is gone.
      const isOver =
        !isProgressOpen(item.state) && (isPart(entry) || isDue(progressHidesAt(entry)));
      if (isOver && !entry.hidden) {
        yield* progress.change(item.id, (current) =>
          current.item.endedAt === item.endedAt && current.item.state === item.state
            ? { ...current, hidden: true }
            : current,
        );
      }
      const bot = bots.get(item.projectId);
      if (bot === undefined) continue;
      if (entry.wake !== null) yield* quietly("waking a bot", wakeBot(entry, bot));
      if (!isProgressOpen(item.state)) continue;
      yield* quietly(
        "looking at work",
        Effect.gen(function* () {
          if (entry.check !== undefined) {
            yield* progress.change(item.id, (current) => applyCheckAlive(current, nowIso));
          } else if (item.follows === null || item.follows.type === "script") {
            yield* readStatusFile(entry, nowIso);
          } else {
            const sighting = yield* look(item.follows, nowIso);
            if (sighting !== null) {
              yield* progress.change(item.id, (current) =>
                applySighting(current, sighting, nowIso),
              );
            }
          }
        }),
      );
    }
  }).pipe(Effect.withSpan("ProgressWatcher.sweep"), (work) =>
    quietly("a look at local work", work),
  );

  const lookRemote = Effect.fnUntraced(function* (
    entry: TrackedProgress,
    bot: OrchestrationProjectShell,
    now: string,
  ) {
    const { item } = entry;
    if (item.follows?.type !== "remote-thread" || bot.mainThreadId == null) return;
    const { server, threadId, environmentId } = item.follows;
    const sighting = yield* connectors
      .callTools({ threadId: bot.mainThreadId, serverName: server }, (call) =>
        readRemoteThread({ call, tracked: entry, threadId, environmentId, now }),
      )
      .pipe(
        Effect.catchIf(
          (error: ConnectorError) =>
            error.reason === "unknown_connection" || error.reason === "not_enabled",
          () => Effect.succeed("gone" as const),
        ),
      );
    const misses = (remoteLooks.get(item.id)?.misses ?? 0) + 1;
    if (sighting === "gone" || (sighting === null && misses >= REMOTE_MISSES)) {
      // Nothing left to read; from here the bot says how it goes.
      yield* progress.change(item.id, (current) => ({
        ...current,
        item: { ...current.item, follows: null },
      }));
      return;
    }
    remoteLooks.set(item.id, {
      at: Date.parse(now),
      misses: sighting === null ? misses : 0,
    });
    if (sighting !== null) {
      yield* progress.change(item.id, (current) => applySighting(current, sighting, now));
    }
  });

  const lookByCheck = Effect.fnUntraced(function* (
    { item, check }: TrackedProgress,
    bot: OrchestrationProjectShell,
    now: string,
  ) {
    if (check === undefined || bot.mainThreadId == null) return;
    const fails = (error: string) =>
      progress.change(item.id, (current) =>
        current.check === undefined
          ? current
          : { ...current, check: { ...current.check, error: error.slice(0, 400) } },
      );
    // The user may have taken full access away since the bot posted it.
    const main = yield* threads.getThreadShell(bot.mainThreadId);
    if (main?.runtimeMode !== "full-access") {
      return yield* fails("it needs full access, which this bot no longer has.");
    }
    yield* checks.run({ check, threadId: bot.mainThreadId, projectId: bot.id }).pipe(
      Effect.matchEffect({
        onFailure: (error) => fails(error.message),
        onSuccess: (seen) =>
          // A check the bot replaced meanwhile has no say.
          progress.change(item.id, (current) =>
            current.check?.command === check.command ? applyCheck(current, seen, now) : current,
          ),
      }),
    );
  });

  const sweepRemote = Effect.gen(function* () {
    const now = yield* DateTime.now;
    const nowMs = DateTime.toEpochMillis(now);
    const due = (yield* progress.tracked).filter(
      ({ item, check }) =>
        isProgressOpen(item.state) &&
        (check !== undefined || item.follows?.type === "remote-thread") &&
        nowMs - (remoteLooks.get(item.id)?.at ?? 0) >=
          (check === undefined ? REMOTE_EVERY_MS : check.everyMinutes * 60_000),
    );
    if (due.length === 0) return;
    const bots = yield* activeBots;
    yield* Effect.forEach(
      due,
      (entry) => {
        const bot = bots.get(entry.item.projectId);
        remoteLooks.set(entry.item.id, {
          at: nowMs,
          misses: remoteLooks.get(entry.item.id)?.misses ?? 0,
        });
        return bot === undefined
          ? Effect.void
          : entry.check === undefined
            ? quietly("reading a thread elsewhere", lookRemote(entry, bot, DateTime.formatIso(now)))
            : quietly("running a check", lookByCheck(entry, bot, DateTime.formatIso(now)));
      },
      { concurrency: 4, discard: true },
    );
  }).pipe(Effect.withSpan("ProgressWatcher.sweepRemote"), (work) =>
    quietly("a look at work elsewhere", work),
  );

  /** What a bot's call to another server's thread tools says about the thread. */
  const learnFromCall = Effect.fnUntraced(function* (
    callerThreadId: ThreadId,
    call: NonNullable<ReturnType<typeof remoteThreadCall>>,
    input: unknown,
    output: unknown,
  ) {
    const asked = Option.getOrUndefined(decodeCallInput(input));
    const answer = Option.getOrUndefined(decodeCallOutput(toolResultValue(output) ?? output));
    const threadId = asked?.threadId ?? answer?.threadId;
    if (threadId === undefined || answer === undefined) return;
    const caller = yield* threads.getThreadShell(callerThreadId);
    if (caller === null || !(yield* activeBots).has(caller.projectId)) return;
    const now = DateTime.formatIso(yield* DateTime.now);
    const all = yield* progress.tracked;
    const known = all.find(
      ({ item }) =>
        item.projectId === caller.projectId &&
        item.follows?.type === "remote-thread" &&
        item.follows.server === call.server &&
        item.follows.threadId === threadId,
    );
    if (call.verb === "launch" || call.verb === "send") {
      yield* progress.found({
        projectId: caller.projectId,
        originThreadId: callerThreadId,
        follows: {
          type: "remote-thread",
          server: call.server,
          threadId,
          ...(asked?.environmentId === undefined ? {} : { environmentId: asked.environmentId }),
          ...(answer.link?.startsWith("https://") ? { link: answer.link } : {}),
        },
        title: clip(progressNote(asked?.title ?? null) ?? UNNAMED_WORK),
        startedAt: now,
      });
      return;
    }
    if (known === undefined) return;
    // A helper started only to watch the thread would list the same work twice.
    const watcher = all.find(
      ({ auto, item }) =>
        auto && item.follows?.type === "task" && item.follows.threadId === callerThreadId,
    );
    if (call.verb === "wait" && watcher !== undefined) {
      yield* progress.change(watcher.item.id, (current) => ({ ...current, hidden: true }));
    }
    const ended = endedState(answer.thread?.status ?? answer.status ?? "");
    // Only a wait that ran its course speaks for the thread's own background work too.
    if (call.verb === "wait" && answer.timedOut === false && ended !== null) {
      yield* progress.change(known.item.id, (current) =>
        applySighting(current, { state: ended, line: null, activeAt: now, known: true }, now),
      );
    }
  });

  const noteBackground = (
    threadId: ThreadId,
    tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>,
  ) =>
    Effect.map(DateTime.now, (now) => {
      const before = background.get(threadId);
      const awaited = tasks.filter(
        (task) => task.awaited === true && (task.kind === "command" || task.kind === "monitor"),
      );
      if (awaited.length === 0) {
        background.delete(threadId);
        return;
      }
      const at = DateTime.formatIso(now);
      background.set(
        threadId,
        new Map(awaited.map((task) => [task.taskId, before?.get(task.taskId) ?? { task, at }])),
      );
    });

  // Runs for every domain event; most return before any work is needed.
  const handle: ProgressWatcher["Service"]["handle"] = (event) => {
    if (event.type === "provider-thread.updated") {
      return noteBackground(event.threadId, event.payload.pendingBackgroundTasks ?? []);
    }
    if (
      event.type !== "turn-item.updated" ||
      event.payload.type !== "dynamic_tool" ||
      isOrchestrationV2WorkActive(event.payload.status)
    ) {
      return Effect.void;
    }
    const { payload } = event;
    const call = remoteThreadCall(payload.toolName ?? "");
    return call === null || payload.status !== "completed"
      ? Effect.void
      : quietly(
          "following a thread elsewhere",
          learnFromCall(event.threadId, call, payload.input, payload.output),
        );
  };

  const start: ProgressWatcher["Service"]["start"] = Effect.fn("ProgressWatcher.start")(
    function* () {
      yield* scheduler.register(
        "progress",
        Effect.gen(function* () {
          const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
          if (nowMs - sweptAt < SWEEP_EVERY_MS) return;
          sweptAt = nowMs;
          yield* sweep;
        }),
      );
      // Apart from the sweep, so a slow server holds up no local work.
      yield* scheduler.register("progress-remote", sweepRemote);
      yield* forkParked(
        Stream.runForEach(threads.streamDomainEvents, handle).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Progress: the event stream failed", { cause }),
          ),
        ),
      );
    },
  );

  return ProgressWatcher.of({ start, handle, sweep, sweepRemote });
});

export const layer = Layer.effect(ProgressWatcher, make);
