import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  botHeartbeatThreadId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ServerCommand,
  type ProgressItem,
  ProgressKey,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Connectors from "../connectors/Connectors.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as Progress from "./Progress.ts";
import * as ProgressChecks from "./ProgressChecks.ts";
import * as ProgressWatcher from "./ProgressWatcher.ts";

const START = Date.parse("2026-12-10T12:00:00Z");
const at = (minutes: number) => DateTime.formatIso(DateTime.makeUnsafe(START + minutes * 60_000));
const bot = ProjectId.make("bot-1");
const main = ThreadId.make("main-1");
const remote = ThreadId.make("mcp:remote-1");

interface World {
  /** What the other T3 server answers for the thread. */
  remote: { status: string; pending: number; text: string };
  runtimeMode: string;
  readonly home: string;
  readonly calls: Array<string>;
  readonly sent: Array<Extract<OrchestrationV2ServerCommand, { type: "message.dispatch" }>>;
  readonly answers: Array<ThreadManagementService.ThreadManagementSendInput>;
}

/** A thread as the projections hold it, with one turn. */
const thread = Effect.fn(function* (input: {
  readonly id: string;
  readonly title?: string;
  readonly startedAt: string;
  readonly status?: string;
  readonly parent?: string;
  readonly asked?: string;
}) {
  const sql = yield* SqlClient.SqlClient;
  const lineage = {
    parentThreadId: input.parent ?? null,
    relationshipToParent: input.parent === undefined ? null : "subagent",
    rootThreadId: input.parent ?? input.id,
  };
  const messageId = `${input.id}:asked`;
  yield* sql`
    INSERT INTO orchestration_v2_projection_threads (
      thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at,
      updated_at, payload_json
    ) VALUES (${input.id}, ${bot}, ${input.title ?? input.id}, 'x', 'x', 'x', ${at(0)}, ${at(0)},
      ${JSON.stringify({ lineage })})
  `;
  yield* sql`
    INSERT INTO orchestration_v2_projection_runs (
      run_id, thread_id, ordinal, provider, status, requested_at, payload_json
    ) VALUES (${`${input.id}:run`}, ${input.id}, 1, 'x', ${input.status ?? "running"}, ${at(0)},
      ${JSON.stringify({ startedAt: input.startedAt, userMessageId: messageId })})
  `;
  yield* sql`
    INSERT INTO orchestration_v2_projection_messages (
      message_id, thread_id, role, streaming, created_at, updated_at, payload_json
    ) VALUES (${messageId}, ${input.id}, 'user', 0, ${at(0)}, ${at(0)},
      ${JSON.stringify({ createdBy: "user", text: input.asked ?? "Hello" })})
  `;
});

const helper = Effect.fn(function* (input: {
  readonly id: string;
  readonly parent: string;
  readonly title: string;
  readonly startedAt: string;
}) {
  const sql = yield* SqlClient.SqlClient;
  yield* thread({ ...input, id: `${input.id}:thread` });
  yield* sql`
    INSERT INTO orchestration_v2_projection_subagents (
      subagent_id, thread_id, parent_node_id, provider, child_thread_id, origin, status, started_at,
      updated_at, payload_json
    ) VALUES (${input.id}, ${input.parent}, 'n', 'x', ${`${input.id}:thread`}, 'app_owned',
      'running', ${input.startedAt}, ${at(0)}, ${JSON.stringify({ title: input.title })})
  `;
});

const endHelper = (id: string, status: string, result: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      UPDATE orchestration_v2_projection_subagents
      SET status = ${status}, payload_json = json_set(payload_json, '$.result', ${result})
      WHERE subagent_id = ${id}
    `;
  });

const remoteCall = (from: string, verb: string, input: object, output: object) =>
  ({
    type: "turn-item.updated",
    threadId: ThreadId.make(from),
    payload: {
      type: "dynamic_tool",
      status: "completed",
      toolName: `mcp__work_ab12__t3_thread_${verb}`,
      input,
      // As providers record it: the text of the result, then its structure.
      output: { content: JSON.stringify(output), structuredContent: output },
    },
  }) as unknown as OrchestrationV2DomainEvent;

const run = <A, E>(
  body: (
    world: World,
  ) => Effect.Effect<
    A,
    E,
    | Progress.Progress
    | ProgressWatcher.ProgressWatcher
    | ProgressChecks.ProgressChecks
    | SqlClient.SqlClient
    | FileSystem.FileSystem
  >,
) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(START);
    const fileSystem = yield* FileSystem.FileSystem;
    const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "progress-" });
    const world: World = {
      remote: { status: "running", pending: 0, text: "Reading the code" },
      runtimeMode: "full-access",
      home,
      calls: [],
      sent: [],
      answers: [],
    };
    const shell = {
      id: bot,
      title: "Pip",
      archivedAt: null,
      mainThreadId: main,
      workspaceRoot: home,
    };
    const layerBase = Layer.mergeAll(
      SqlitePersistence.layerMemory,
      SecureRandom.layerWebCrypto,
      Layer.mock(ProjectService.ProjectService)({
        listShells: () => Effect.succeed([shell] as never),
        getShell: () => Effect.succeed(Option.some(shell) as never),
      }),
    );
    const layerProgress = Progress.layer.pipe(Layer.provideMerge(layerBase));
    const layer = ProgressWatcher.layer.pipe(
      Layer.provideMerge(ProgressChecks.layer),
      Layer.provideMerge(layerProgress),
      Layer.provide(
        Layer.mergeAll(
          ProcessRunner.layer,
          Layer.mock(Scheduler.Scheduler)({}),
          Layer.mock(Connectors.Connectors)({
            catalog: [],
            callTools: (target, use) =>
              use((tool) =>
                Effect.sync(() => {
                  world.calls.push(`${target.serverName} ${tool.name}`);
                  if (tool.name === "t3_thread_read") {
                    return {
                      thread: {
                        status: world.remote.status,
                        updatedAt: at(0),
                        pendingRequestCount: world.remote.pending,
                        pendingBackgroundTasks: [],
                      },
                      items: [{ type: "assistant_message", text: world.remote.text }],
                    };
                  }
                  return tool.arguments.action === "list"
                    ? { requestIds: ["q1"] }
                    : { questions: [{ question: "Ship it now?" }] };
                }),
              ),
          }),
          Layer.effect(
            ThreadManagementService.ThreadManagementService,
            Effect.gen(function* () {
              const sql = yield* SqlClient.SqlClient;
              return ThreadManagementService.ThreadManagementService.of({
                getThreadShell: (threadId: ThreadId) =>
                  sql<{ readonly payload_json: string }>`
                    SELECT payload_json FROM orchestration_v2_projection_threads
                    WHERE thread_id = ${threadId}
                  `.pipe(
                    Effect.zipWith(DateTime.now, ([row], updatedAt) =>
                      row === undefined
                        ? null
                        : {
                            ...JSON.parse(row.payload_json),
                            id: threadId,
                            runtimeMode: world.runtimeMode,
                            projectId: bot,
                            archivedAt: null,
                            deletedAt: null,
                            updatedAt,
                            latestVisibleMessage: null,
                            pendingRuntimeRequest: null,
                          },
                    ),
                    Effect.orDie,
                  ),
                sendToThread: (input: World["answers"][number]) =>
                  Effect.sync(() => {
                    world.answers.push(input);
                    return {} as never;
                  }),
                dispatch: (command: World["sent"][number]) =>
                  Effect.sync(() => {
                    world.sent.push(command);
                    return {} as never;
                  }),
                streamDomainEvents: Stream.never,
              } as never);
            }),
          ).pipe(Layer.provide(SqlitePersistence.layerMemory)),
        ).pipe(Layer.provideMerge(layerBase)),
      ),
    );
    return yield* body(world).pipe(Effect.provide(layer));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const listed = Effect.gen(function* () {
  const progress = yield* Progress.Progress;
  return Option.getOrThrow(yield* progress.subscribe.pipe(Stream.runHead)).items;
});
const summary = (items: ReadonlyArray<ProgressItem>) =>
  items.map((item) => `${item.title}: ${item.state}`).toSorted();
const sweep = Effect.flatMap(ProgressWatcher.ProgressWatcher, (watcher) => watcher.sweep);
const sweepRemote = Effect.flatMap(
  ProgressWatcher.ProgressWatcher,
  (watcher) => watcher.sweepRemote,
);
const handle = (event: OrchestrationV2DomainEvent) =>
  Effect.flatMap(ProgressWatcher.ProgressWatcher, (watcher) => watcher.handle(event));

it.effect("lists every kind of long work by itself, once, and nothing that is only upkeep", () =>
  run(() =>
    Effect.gen(function* () {
      yield* thread({ id: main, startedAt: at(0), asked: "Plan our **ski** trip" });
      yield* thread({ id: "routine:1", title: "Morning money check", startedAt: at(0) });
      yield* thread({ id: botHeartbeatThreadId(bot), startedAt: at(0) });
      yield* thread({ id: "beside", startedAt: at(2), asked: "Quick one" });
      yield* thread({ id: "asker", startedAt: at(0) });
      yield* helper({ id: "h1", parent: "asker", title: "Compare insurers", startedAt: at(0) });
      yield* helper({ id: "h2", parent: "h1:thread", title: "Nested", startedAt: at(0) });
      yield* sweep;
      assert.lengthOf(yield* listed, 0);
      yield* TestClock.adjust("3 minutes");
      yield* sweep;
      yield* sweep;
      assert.deepStrictEqual(summary(yield* listed), [
        "Compare insurers: working",
        "Morning money check: working",
        "Plan our ski trip: working",
      ]);
      yield* endHelper("h1", "failed", "The site asked for a login");
      yield* TestClock.adjust("1 minute");
      yield* sweep;
      const failed = (yield* listed).find((item) => item.state === "failed");
      assert.strictEqual(failed?.note, "The site asked for a login");
      // Nothing keeps running on Home once its thread is gone.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`DELETE FROM orchestration_v2_projection_threads WHERE thread_id = 'routine:1'`;
      yield* sweep;
      assert.notInclude(summary(yield* listed), "Morning money check: working");
    }),
  ),
);

it.effect("a bot's own words replace what Boops found, and a helper reports on its own task", () =>
  run(() =>
    Effect.gen(function* () {
      const progress = yield* Progress.Progress;
      yield* thread({ id: main, startedAt: at(0), asked: "Make the film" });
      yield* TestClock.adjust("3 minutes");
      yield* sweep;
      assert.deepStrictEqual(summary(yield* listed), ["Make the film: working"]);
      const { item, statusFile } = yield* progress.report({
        projectId: bot,
        originThreadId: main,
        key: ProgressKey.make("film"),
        report: { title: "Render the film", done: 0, total: 40 },
      });
      assert.match(statusFile ?? "", /\.progress\/film\.json$/);
      yield* sweep;
      assert.deepStrictEqual(summary(yield* listed), ["Render the film: working"]);

      yield* helper({ id: "h1", parent: main, title: "Cut the trailer", startedAt: at(0) });
      yield* sweep;
      const follows = { type: "task", taskId: "h1", threadId: "h1:thread" } as never;
      yield* progress.report({
        projectId: bot,
        originThreadId: ThreadId.make("h1:thread"),
        follows,
        report: { steps: ["Pick", "Cut"], step: 2 },
      });
      const trailer = (yield* listed).find((each) => each.title === "Cut the trailer");
      assert.strictEqual(trailer?.step, 2);
      yield* progress.hide({ itemId: item.id, hidden: true });
      assert.deepStrictEqual(summary(yield* listed), ["Cut the trailer: working"]);
    }),
  ),
);

it.effect("a program's status file moves its item and closes it, with no turn", () =>
  run((world) =>
    Effect.gen(function* () {
      const progress = yield* Progress.Progress;
      const fileSystem = yield* FileSystem.FileSystem;
      yield* thread({ id: main, startedAt: at(0) });
      const { statusFile } = yield* progress.report({
        projectId: bot,
        originThreadId: main,
        key: ProgressKey.make("film"),
        report: { title: "Render the film" },
      });
      const write = (json: string, minutes: number) =>
        fileSystem
          .writeFileString(statusFile!, json)
          .pipe(
            Effect.andThen(
              fileSystem.utimes(
                statusFile!,
                (START + minutes * 60_000) / 1000,
                (START + minutes * 60_000) / 1000,
              ),
            ),
          );
      yield* write('{"state":"done"}', -60);
      yield* sweep;
      assert.strictEqual((yield* listed)[0]?.state, "working");
      yield* write('{"done":12,', 1);
      yield* sweep;
      yield* write('{"done":12,"total":40,"note":"Scene 3"}', 2);
      yield* sweep;
      const [moving] = yield* listed;
      assert.deepStrictEqual([moving?.count, moving?.note], [{ done: 12, total: 40 }, "Scene 3"]);
      assert.isNull(yield* progress.heartbeatNote(bot));
      yield* progress.report({
        projectId: bot,
        originThreadId: main,
        key: ProgressKey.make("film"),
        report: { state: "needs-you", note: "The disk is full" },
      });
      yield* write('{"done":13,"total":40}', 2.5);
      yield* sweep;
      assert.strictEqual((yield* listed)[0]?.state, "working");
      yield* write('{"state":"done","note":"film.mp4 is ready"}', 3);
      yield* sweep;
      const [done] = yield* listed;
      assert.deepStrictEqual([done?.state, done?.note], ["done", "film.mp4 is ready"]);
      // The bot ended its turn while it ran, so the end wakes it, once.
      yield* sweep;
      yield* sweep;
      assert.lengthOf(world.sent, 1);
      assert.include(world.sent[0]?.text, "film.mp4 is ready");
      // Clients hear that the result has had its time; what the bot adds later is no new row.
      const told = yield* progress.subscribeChanges;
      yield* TestClock.adjust("11 minutes");
      yield* sweep;
      yield* PubSub.take(told);
      assert.lengthOf(yield* listed, 0);
      const film = { projectId: bot, originThreadId: main, key: ProgressKey.make("film") };
      yield* progress.report({ ...film, report: { state: "done", note: "Sent it to Anna" } });
      assert.lengthOf(yield* listed, 0);
      yield* progress.report({ ...film, report: { note: "Rendering it again" } });
      assert.deepStrictEqual(summary(yield* listed), ["Render the film: working"]);
    }).pipe(Effect.scoped),
  ),
);

it.effect("what failed inside a helper does not come back once the helper is forgotten", () =>
  run(() =>
    Effect.gen(function* () {
      const progress = yield* Progress.Progress;
      yield* thread({ id: main, startedAt: at(0), status: "completed" });
      yield* helper({ id: "h1", parent: main, title: "Clean up photos", startedAt: at(0) });
      yield* TestClock.adjust("3 minutes");
      yield* sweep;
      const part = {
        projectId: bot,
        originThreadId: ThreadId.make("h1:thread"),
        key: ProgressKey.make("move"),
      };
      yield* progress.report({ ...part, report: { title: "Move 2019", state: "failed" } });
      assert.deepStrictEqual(summary(yield* listed), ["Clean up photos: working"]);
      yield* endHelper("h1", "completed", "Moved the rest by hand");
      yield* TestClock.adjust("1 minute");
      yield* sweep;
      yield* sweep;
      assert.lengthOf(yield* progress.tracked, 1);
      assert.lengthOf(yield* listed, 0);
    }),
  ),
);

it.effect(
  "follows a thread on another T3 server and wakes the bot when it asks and when it ends",
  () =>
    run((world) =>
      Effect.gen(function* () {
        yield* thread({ id: main, startedAt: at(0) });
        yield* helper({ id: "watch", parent: main, title: "Watch the thread", startedAt: at(0) });
        // Started from a helper of a side conversation, so that conversation hears of it.
        const over = { startedAt: at(0), status: "completed" };
        yield* thread({ id: "side", ...over });
        yield* thread({ id: "side-helper", parent: "side", ...over });
        yield* handle(
          remoteCall(
            "side-helper",
            "launch",
            { title: "Fix the sign-in bug" },
            { threadId: remote },
          ),
        );
        yield* TestClock.adjust("3 minutes");
        yield* sweep;
        yield* sweepRemote;
        // A helper kept only to watch it would list the same work twice.
        yield* handle(
          remoteCall(
            "watch:thread",
            "wait",
            { threadId: remote },
            { status: "running", timedOut: true },
          ),
        );
        const [following] = yield* listed;
        assert.deepStrictEqual(summary(yield* listed), ["Fix the sign-in bug: working"]);
        assert.deepStrictEqual(
          [following?.title, following?.conversationId, following?.note],
          ["Fix the sign-in bug", "side", "Reading the code"],
        );
        yield* sweepRemote;
        assert.lengthOf(world.calls, 1);

        world.remote = { status: "running", pending: 1, text: "Reading the code" };
        yield* TestClock.adjust("1 minute");
        yield* sweepRemote;
        yield* sweep;
        yield* sweep;
        assert.lengthOf(world.sent, 1);
        assert.strictEqual(world.sent[0]?.threadId, "side");
        assert.strictEqual(world.sent[0]?.notification?.outcome, "updated");
        assert.include(world.sent[0]?.text, "asks: Ship it now?");
        yield* TestClock.adjust("4 minutes");
        yield* sweepRemote;
        const [asking] = yield* listed;
        assert.deepStrictEqual([asking?.state, asking?.note], ["needs-you", "Ship it now?"]);
        const progress = yield* Progress.Progress;
        yield* progress.answer({ itemId: asking!.id, text: "Tonight" });
        assert.strictEqual(world.answers[0]?.threadId, "side");
        assert.strictEqual(world.answers[0]?.createdBy, "user");
        assert.include(world.answers[0]?.text, "Tonight");
        yield* sweepRemote;
        assert.deepStrictEqual(summary(yield* listed), ["Fix the sign-in bug: working"]);
        yield* Effect.flip(progress.answer({ itemId: asking!.id, text: "Tonight" }));

        world.remote = { status: "completed", pending: 0, text: "Shipped in 4f2a" };
        yield* TestClock.adjust("1 minute");
        yield* sweepRemote;
        yield* sweep;
        yield* sweep;
        assert.lengthOf(world.sent, 2);
        assert.include(world.sent[1]?.text, "Shipped in 4f2a");
        assert.deepStrictEqual(summary(yield* listed), ["Fix the sign-in bug: done"]);

        // Messaging it again starts the work again; the bot waiting it out itself needs no wake.
        yield* handle(remoteCall(main, "send", { threadId: remote }, { threadId: remote }));
        assert.lengthOf(yield* listed, 1);
        assert.deepStrictEqual(summary(yield* listed), ["Fix the sign-in bug: working"]);
        yield* handle(
          remoteCall(main, "wait", { threadId: remote }, { status: "completed", timedOut: false }),
        );
        yield* sweep;
        assert.deepStrictEqual(summary(yield* listed), ["Fix the sign-in bug: done"]);
        assert.lengthOf(world.sent, 2);
      }),
    ),
);

it.effect("a heartbeat hears only about work that Boops cannot see for itself", () =>
  run(() =>
    Effect.gen(function* () {
      const progress = yield* Progress.Progress;
      yield* thread({ id: main, startedAt: at(0) });
      yield* helper({ id: "h1", parent: main, title: "Moving along", startedAt: at(0) });
      yield* TestClock.adjust("3 minutes");
      yield* sweep;
      assert.isNull(yield* progress.heartbeatNote(bot));
      yield* progress.report({
        projectId: bot,
        originThreadId: main,
        key: ProgressKey.make("parcel"),
        report: { title: "Skis on their way", state: "waiting", eta: at(60) },
      });
      yield* TestClock.adjust("2 hours");
      yield* sweep;
      const note = yield* progress.heartbeatNote(bot);
      assert.include(note, 'parcel "Skis on their way": Waiting, was due');
      assert.notInclude(note, "Moving along");
    }),
  ),
);

it.effect(
  "a check follows work anywhere with no turn, and only while the bot has full access",
  () =>
    run((world) =>
      Effect.gen(function* () {
        const progress = yield* Progress.Progress;
        const checks = yield* ProgressChecks.ProgressChecks;
        const fileSystem = yield* FileSystem.FileSystem;
        yield* thread({ id: main, startedAt: at(0) });
        const says = (json: string) => fileSystem.writeFileString(`${world.home}/build.json`, json);
        const check = { command: "cat build.json", everyMinutes: 30 };
        const post = (last: string) =>
          progress.report({
            projectId: bot,
            originThreadId: main,
            key: ProgressKey.make("release"),
            check: { ...check, last },
            report: { title: "Release build" },
          });
        const look = TestClock.adjust("30 minutes").pipe(
          Effect.andThen(sweepRemote),
          Effect.andThen(sweep),
        );
        const now = Effect.map(listed, ([item]) => [item?.state, item?.note]);

        yield* says('{"status":"in_progress"}');
        const refused = yield* Effect.flip(checks.run({ check, threadId: main, projectId: bot }));
        assert.include(refused.message, "in_progress");

        yield* says('{"state":"working","note":"Compiling","eta":"soon"}');
        yield* post("");
        yield* look;
        assert.deepStrictEqual(yield* now, ["working", "Compiling"]);
        assert.isNull((yield* listed)[0]?.eta);
        yield* progress.report({
          projectId: bot,
          originThreadId: main,
          key: ProgressKey.make("release"),
          report: { note: "Waiting for a Mac" },
        });
        yield* look;
        assert.deepStrictEqual(yield* now, ["working", "Waiting for a Mac"]);
        // Alive between two looks, though they are further apart than followed work may be silent.
        yield* TestClock.adjust("20 minutes");
        yield* sweep;
        assert.isNull(yield* progress.heartbeatNote(bot));

        yield* says('{"state":"needs-you","note":"Approve the deploy"}');
        yield* look;
        yield* look;
        assert.deepStrictEqual(yield* now, ["needs-you", "Approve the deploy"]);
        assert.lengthOf(world.sent, 1);
        assert.include(world.sent[0]?.text, "Approve the deploy");

        yield* says('{"state":"done","note":"0.1.9 is out"}');
        world.runtimeMode = "approval-required";
        yield* look;
        assert.deepStrictEqual(yield* now, ["needs-you", "Approve the deploy"]);
        assert.include(yield* progress.heartbeatNote(bot), "needs full access");
        world.runtimeMode = "full-access";
        yield* look;
        yield* sweep;
        assert.deepStrictEqual(yield* now, ["done", "0.1.9 is out"]);
        assert.lengthOf(world.sent, 2);
        assert.include(world.sent[1]?.text, "0.1.9 is out");
      }),
    ),
);

it.effect("a check can read a connector's tool, which its command turns into a status", () =>
  run((world) =>
    Effect.gen(function* () {
      const checks = yield* ProgressChecks.ProgressChecks;
      const seen = yield* checks.run({
        projectId: bot,
        threadId: main,
        check: {
          command: `sed -E 's/.*"status":"([a-z]+)".*/{"note":"\\1"}/'`,
          everyMinutes: 5,
          tool: { server: "work_ab12", name: "t3_thread_read", arguments: { threadId: remote } },
        },
      });
      assert.deepStrictEqual(seen.report, { note: "running" });
      assert.deepStrictEqual(world.calls, ["work_ab12 t3_thread_read"]);
    }),
  ),
);
