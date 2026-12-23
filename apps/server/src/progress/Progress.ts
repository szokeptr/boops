/**
 * Work in flight, for every bot: what it is, how far along, and when it will be done. Boops keeps
 * an item current from what its work does (see ProgressWatcher.ts); the bot, or a program writing
 * the item's status file, reports what Boops cannot see.
 */
import {
  CommandId,
  isProgressOpen,
  MessageId,
  PROGRESS_MAX_OPEN_PER_BOT,
  PROGRESS_TOOL_NAME,
  ProgressError,
  type ProgressAnswerInput,
  type ProgressFollows,
  type ProgressHideInput,
  type ProgressItem,
  ProgressItemId,
  ProgressKey,
  type ProgressSnapshot,
  type ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { progressSilenceMs, progressView } from "@t3tools/shared/progress";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import {
  applyAnswer,
  applyReport,
  isUnchanged,
  progressLeavesAt,
  type ProgressCheck,
  type ProgressReport,
  routineProgressNote,
  sameFollows,
  TrackedProgress,
} from "./progressRules.ts";

/** Work Boops found running, before any bot described it. */
export interface FoundWork {
  readonly projectId: ProjectId;
  readonly originThreadId: ThreadId;
  readonly follows: ProgressFollows;
  readonly title: string;
  readonly startedAt: string;
}

export class Progress extends Context.Service<
  Progress,
  {
    /** Every active bot's items now, then again after any change. */
    readonly subscribe: Stream.Stream<ProgressSnapshot, ProgressError>;
    /** What `subscribe` sends, once. */
    readonly shown: Effect.Effect<ReadonlyArray<ProgressItem>, ProgressError>;
    readonly subscribeChanges: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>;
    /** The bot's items, the ones the user hid included. */
    readonly listForBot: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<ProgressItem>, ProgressError>;
    /**
     * The bot reports on its work: updates its item with this key or following this work, or adds
     * one. Reporting on an ended item opens it again.
     */
    readonly report: (input: {
      readonly projectId: ProjectId;
      readonly originThreadId: ThreadId;
      readonly key?: ProgressKey | undefined;
      readonly follows?: ProgressFollows | undefined;
      readonly report: ProgressReport;
      /** How Boops keeps it current from now on, and what that printed just now. */
      readonly check?: (ProgressCheck & { readonly last: string }) | undefined;
      /** Names a new item when the report does not. */
      readonly fallbackTitle?: string | undefined;
    }) => Effect.Effect<
      { readonly item: ProgressItem; readonly statusFile: string | null },
      ProgressError
    >;
    /** Takes the bot's items away; returns how many there were. */
    readonly remove: (input: {
      readonly projectId: ProjectId;
      readonly keys: ReadonlyArray<ProgressKey>;
    }) => Effect.Effect<number, ProgressError>;
    /** The user hides an item, or brings it back. */
    readonly hide: (input: ProgressHideInput) => Effect.Effect<void, ProgressError>;
    /** The user answers work that needs them. The bot reads it in the work's conversation. */
    readonly answer: (input: ProgressAnswerInput) => Effect.Effect<void, ProgressError>;
    /** What a heartbeat should look into, or null when nothing needs the bot. */
    readonly heartbeatNote: (projectId: ProjectId) => Effect.Effect<string | null>;
    /** What is on the list, for a routine that may look at work missing from it. */
    readonly routineNote: (projectId: ProjectId) => Effect.Effect<string | null>;
    /** Every item, for the watcher. */
    readonly tracked: Effect.Effect<ReadonlyArray<TrackedProgress>, ProgressError>;
    /** Adds work Boops found, unless an item follows it already. An ended one opens again. */
    readonly found: (work: FoundWork) => Effect.Effect<void, ProgressError>;
    /** Applies `change` to the item as it is now; null deletes it. */
    readonly change: (
      itemId: ProgressItemId,
      change: (tracked: TrackedProgress) => TrackedProgress | null,
    ) => Effect.Effect<void, ProgressError>;
    /** Where a program reports on this item without a turn. */
    readonly statusFile: (
      item: Pick<ProgressItem, "projectId" | "key">,
    ) => Effect.Effect<string | null, ProgressError>;
  }
>()("boops/progress/Progress") {}

const failure = (message: string) => (cause: unknown) => new ProgressError({ message, cause });
const invalid = (message: string) => new ProgressError({ message });

const TrackedJson = Schema.fromJsonString(TrackedProgress);
const decodeTracked = Schema.decodeUnknownOption(TrackedJson);
const encodeTracked = Schema.encodeEffect(TrackedJson);

/** Inside the bot's home, so a program run by the bot may write it under any permission mode. */
const STATUS_FOLDER = ".progress";

const keyFrom = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "work";

/** A key named after the work that none of the bot's items has. */
const freeKey = (own: ReadonlyArray<TrackedProgress>, title: string) => {
  const slug = keyFrom(title);
  const taken = new Set<string>(own.map(({ item }) => item.key));
  let key = slug;
  for (let copy = 2; taken.has(key); copy++) key = `${slug}-${copy}`;
  return ProgressKey.make(key);
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const random = yield* SecureRandom.SecureRandom;
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const changes = yield* PubSub.unbounded<void>();
  const notify = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  // The watcher, bots and status files all read, change and write back.
  const writing = yield* Semaphore.make(1);

  const select = (where: { readonly projectId?: ProjectId; readonly itemId?: string }) =>
    sql<{ readonly tracked_json: string }>`
      SELECT tracked_json FROM progress_items
      WHERE ${where.projectId === undefined ? sql`1 = 1` : sql`project_id = ${where.projectId}`}
        AND ${where.itemId === undefined ? sql`1 = 1` : sql`item_id = ${where.itemId}`}
    `.pipe(
      Effect.map((rows) => rows.flatMap((row) => Option.toArray(decodeTracked(row.tracked_json)))),
      Effect.mapError(failure("Could not read the work in progress.")),
    );

  const save = Effect.fnUntraced(
    function* (tracked: TrackedProgress) {
      const { item } = tracked;
      const json = yield* encodeTracked(tracked);
      yield* sql`
      INSERT INTO progress_items (item_id, project_id, item_key, ended_at, tracked_json)
      VALUES (${item.id}, ${item.projectId}, ${item.key}, ${item.endedAt}, ${json})
      ON CONFLICT (item_id) DO UPDATE SET
        item_key = excluded.item_key,
        ended_at = excluded.ended_at,
        tracked_json = excluded.tracked_json
    `;
    },
    Effect.mapError(failure("Could not save the work in progress.")),
  );

  const drop = (itemId: ProgressItemId) =>
    sql`DELETE FROM progress_items WHERE item_id = ${itemId}`.pipe(
      Effect.mapError(failure("Could not remove the work in progress.")),
    );

  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

  const readSnapshot = Effect.gen(function* () {
    const [all, shells, now] = yield* Effect.all([
      select({}),
      projects.listShells().pipe(Effect.mapError(failure("Could not read the bots."))),
      DateTime.now,
    ]);
    const active = new Set(shells.filter((shell) => shell.archivedAt == null).map((s) => s.id));
    const nowMs = DateTime.toEpochMillis(now);
    return {
      items: all.flatMap((tracked) =>
        !tracked.hidden &&
        active.has(tracked.item.projectId) &&
        (progressLeavesAt(tracked) ?? Number.POSITIVE_INFINITY) > nowMs
          ? [tracked.item]
          : [],
      ),
    } satisfies ProgressSnapshot;
  });

  const subscribe: Progress["Service"]["subscribe"] = Stream.unwrap(
    Effect.gen(function* () {
      // Subscribe before the first read so no change between them is missed.
      const signals = yield* PubSub.subscribe(changes);
      return Stream.concat(
        Stream.fromEffect(readSnapshot),
        Stream.fromSubscription(signals).pipe(Stream.mapEffect(() => readSnapshot)),
      ).pipe(
        Stream.changesWith((previous, next) => JSON.stringify(previous) === JSON.stringify(next)),
      );
    }),
  );

  const statusFile: Progress["Service"]["statusFile"] = Effect.fnUntraced(function* (item) {
    const bot = yield* projects
      .getShell(item.projectId)
      .pipe(Effect.mapError(failure("Could not read the bot.")));
    return Option.match(bot, {
      onNone: () => null,
      onSome: (shell) => path.join(shell.workspaceRoot, STATUS_FOLDER, `${item.key}.json`),
    });
  });

  /** The conversation a thread's work belongs to; routines and heartbeats speak in the main one. */
  const conversationOf = (threadId: ThreadId) =>
    sql<{ readonly root: string | null }>`
      SELECT json_extract(payload_json, '$.lineage.rootThreadId') AS root
      FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map(([row]) =>
        row?.root == null || /^(?:routine|heartbeat):/.test(row.root)
          ? null
          : ThreadId.make(row.root),
      ),
      Effect.mapError(failure("Could not read the conversation.")),
    );

  const newItem = Effect.fnUntraced(function* (input: {
    readonly projectId: ProjectId;
    readonly originThreadId: ThreadId;
    readonly key: ProgressKey;
    readonly title: string;
    readonly follows: ProgressFollows | null;
    readonly startedAt: string;
    readonly auto: boolean;
    readonly now: string;
  }) {
    const id = yield* random
      .uuidV4()
      .pipe(Effect.mapError(failure("Could not save the work in progress.")));
    return {
      item: {
        id: ProgressItemId.make(`progress-${id}`),
        projectId: input.projectId,
        conversationId: yield* conversationOf(input.originThreadId),
        key: input.key,
        title: input.title.slice(0, 100).trim(),
        state: "working",
        note: null,
        choices: [],
        steps: [],
        step: null,
        count: null,
        eta: null,
        firstEta: null,
        follows: input.follows,
        startedAt: input.startedAt,
        activeAt: input.now,
        updatedAt: input.now,
        endedAt: null,
      },
      auto: input.auto,
      hidden: false,
      originThreadId: input.originThreadId,
      question: null,
      line: null,
      wake: null,
      reportAt: null,
      paceFrom: null,
    } satisfies TrackedProgress;
  });

  const report: Progress["Service"]["report"] = Effect.fn("Progress.report")(function* (input) {
    const { projectId, originThreadId, key, check } = input;
    const follows = check === undefined ? input.follows : ({ type: "script" } as const);
    const own = yield* select({ projectId });
    const byKey = own.find(({ item }) => item.key === key);
    const byWork =
      input.follows && own.find(({ item }) => sameFollows(item.follows, input.follows!));
    const now = yield* nowIso;
    let current = byKey ?? byWork;
    if (current === undefined) {
      const title = input.report.title ?? input.fallbackTitle;
      if (title === undefined) {
        return yield* invalid(
          key === undefined
            ? "Pass a key and a title to start an item."
            : `You have no item "${key}". Pass a title to start one.`,
        );
      }
      const open = own.filter(({ item, auto }) => !auto && isProgressOpen(item.state)).length;
      if (open >= PROGRESS_MAX_OPEN_PER_BOT) {
        return yield* invalid(
          `You already track ${open} pieces of work. Close what has ended, or make this a step of one of them.`,
        );
      }
      current = yield* newItem({
        projectId,
        originThreadId,
        key: key ?? freeKey(own, title),
        title,
        follows: follows ?? null,
        startedAt: now,
        auto: false,
        now,
      });
    }
    const next = applyReport(current, input.report, now);
    const saved: TrackedProgress = {
      ...next,
      item: {
        ...next.item,
        key: key ?? next.item.key,
        follows: follows ?? next.item.follows,
      },
      auto: false,
      hidden: isProgressOpen(current.item.state) && current.hidden,
      // Work is looked at one way at a time.
      ...(follows === undefined ? {} : { check: check && { ...check, error: null } }),
    };
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          // The bot now describes the work this thread was doing, so the thread's own entry goes.
          for (const other of own) {
            const { item, auto } = other;
            if (item.id === saved.item.id) continue;
            const same = input.follows !== undefined && sameFollows(item.follows, input.follows);
            const ownTurn =
              auto && item.follows?.type === "thread" && item.follows.threadId === originThreadId;
            if (same || ownTurn) yield* drop(item.id);
          }
          yield* save(saved);
        }),
      )
      .pipe(Effect.mapError(failure("Could not save the work in progress.")));
    yield* notify;
    const { item } = saved;
    if (saved.check || (item.follows !== null && item.follows.type !== "script")) {
      return { item, statusFile: null };
    }
    const file = yield* statusFile(item);
    if (file !== null) {
      yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true }).pipe(Effect.ignore);
    }
    return { item, statusFile: file };
  }, writing.withPermits(1));

  const remove: Progress["Service"]["remove"] = Effect.fn("Progress.remove")(function* (input) {
    if (input.keys.length === 0) return 0;
    const removed = yield* sql`
      DELETE FROM progress_items
      WHERE project_id = ${input.projectId} AND item_key IN ${sql.in(input.keys)}
      RETURNING item_id
    `.pipe(Effect.mapError(failure("Could not remove the work in progress.")));
    if (removed.length > 0) yield* notify;
    return removed.length;
  }, writing.withPermits(1));

  const change: Progress["Service"]["change"] = Effect.fnUntraced(function* (itemId, apply) {
    const [current] = yield* select({ itemId });
    if (current === undefined) return;
    const next = apply(current);
    if (next === null) yield* drop(itemId);
    else if (isUnchanged(next, current)) return;
    else yield* save(next);
    yield* notify;
  }, writing.withPermits(1));

  const hide: Progress["Service"]["hide"] = Effect.fn("Progress.hide")(function* (input) {
    const [current] = yield* select({ itemId: input.itemId });
    if (current === undefined) return yield* invalid("This work is no longer listed.");
    yield* change(input.itemId, (tracked) => ({ ...tracked, hidden: input.hidden }));
  });

  const answer: Progress["Service"]["answer"] = Effect.fn("Progress.answer")(function* (input) {
    const [current] = yield* select({ itemId: input.itemId });
    if (current?.item.state !== "needs-you") {
      return yield* invalid("This work no longer waits on you.");
    }
    const { item } = current;
    const bot = yield* projects
      .getShell(item.projectId)
      .pipe(Effect.mapError(failure("Could not read the bot.")));
    const threadId =
      item.conversationId ?? (Option.isSome(bot) ? (bot.value.mainThreadId ?? null) : null);
    if (threadId === null) return yield* invalid("This bot has no conversation to answer in.");
    // One id per time it asked, so a double tap delivers one answer.
    const id = `progress-answer:${item.id}:${item.updatedAt}`;
    const asked = item.note === null ? "" : `: "${item.note}"`;
    yield* threads
      .sendToThread({
        projectId: item.projectId,
        threadId,
        commandId: CommandId.make(id),
        messageId: MessageId.make(id),
        text: `[Home feed] You need me for "${item.title}"${asked}\n\n${input.text}`,
        attachments: [],
        mode: "queue",
        createdBy: "user",
        creationSource: "server",
      })
      .pipe(Effect.mapError(failure("Could not send your answer to the bot.")));
    const now = yield* nowIso;
    yield* change(item.id, (tracked) => applyAnswer(tracked, input.text, now));
  });

  const found: Progress["Service"]["found"] = Effect.fn("Progress.found")(function* (work) {
    const own = yield* select({ projectId: work.projectId });
    const now = yield* nowIso;
    const known = own.find(({ item }) => sameFollows(item.follows, work.follows));
    if (known !== undefined) {
      if (isProgressOpen(known.item.state)) return;
      const again = applyReport(known, { state: "working" }, now);
      yield* save({ ...again, hidden: false, line: null });
    } else {
      yield* save(yield* newItem({ ...work, key: freeKey(own, work.title), auto: true, now }));
    }
    yield* notify;
  }, writing.withPermits(1));

  const listForBot: Progress["Service"]["listForBot"] = Effect.fn("Progress.listForBot")(
    function* (projectId) {
      return (yield* select({ projectId })).map(({ item }) => item);
    },
  );

  const heartbeatNote: Progress["Service"]["heartbeatNote"] = Effect.fn("Progress.heartbeatNote")(
    function* (projectId) {
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const open = (yield* select({ projectId })).filter(({ item }) => isProgressOpen(item.state));
      const lines = open.flatMap(({ item, check }) => {
        const broken = check?.error ?? null;
        const quiet = progressSilenceMs(item, nowMs) !== null;
        // Followed work that is moving needs nobody to look at it.
        if (item.follows !== null && !quiet && item.state !== "needs-you" && broken === null) {
          return [];
        }
        const { flag, facts } = progressView(item, nowMs);
        const status = [flag?.label ?? "Working", ...facts].join(", ");
        const note = item.note === null ? "" : ` Last said: ${item.note}`;
        const fails = broken === null ? "" : ` Its check fails: ${broken}`;
        return [`- ${item.key} "${item.title}": ${status}.${note}${fails}`];
      });
      return lines.length === 0
        ? null
        : `The user sees this work of yours as in progress, and only you can say where it stands:\n${lines.join("\n")}\nCheck each one, then update it with ${PROGRESS_TOOL_NAME}: a fresh note, step, count or eta, or state done, failed or stopped once it has ended. Tell the user through tell_main_conversation only when one finished, failed, needs them, or slipped a lot, and they have not heard yet. Never leave one as working that you could not confirm.`;
    },
    Effect.catch((cause) =>
      Effect.logWarning("Could not read the work in progress for a heartbeat", { cause }).pipe(
        Effect.as(null),
      ),
    ),
  );

  const routineNote: Progress["Service"]["routineNote"] = (projectId) =>
    listForBot(projectId).pipe(
      Effect.map(routineProgressNote),
      Effect.catch((cause) =>
        Effect.logWarning("Could not read the work in progress for a routine", { cause }).pipe(
          Effect.as(null),
        ),
      ),
    );

  return Progress.of({
    subscribe,
    shown: Effect.map(readSnapshot, ({ items }) => items),
    subscribeChanges: PubSub.subscribe(changes),
    listForBot,
    report,
    remove,
    hide,
    answer,
    heartbeatNote,
    routineNote,
    tracked: select({}),
    found,
    change,
    statusFile,
  });
});

export const layer = Layer.effect(Progress, make);
