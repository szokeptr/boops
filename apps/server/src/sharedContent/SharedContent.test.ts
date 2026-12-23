import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  type ChatAttachment,
  ChatAttachmentId,
  EnvironmentId,
  EventId,
  MessageId,
  type OrchestrationMessageContext,
  type OrchestrationV2DomainEvent,
  ProjectId,
  ProviderInstanceId,
  RunId,
  type SharedContentItem,
  type SharedContentKind,
  ThreadId,
} from "@t3tools/contracts";
import { hostedThreadLink } from "@t3tools/shared/threadLinks";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SharedContent from "./SharedContent.ts";

const bot = ProjectId.make("bot");
const main = ThreadId.make("main");
const routine = ThreadId.make("routine:digest");
const helper = ThreadId.make("helper");
const providerInstanceId = ProviderInstanceId.make("claude");
const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 11, 1, 0, minute));

const createProject = (projectId: ProjectId, workspaceRoot: string) =>
  Effect.flatMap(ProjectStore.ProjectStoreV2, (projects) =>
    projects.apply({
      sequence: 0,
      eventId: EventId.make(`created:${projectId}`),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt: DateTime.formatIso(at(0)),
      commandId: null,
      causationEventId: null,
      correlationId: null,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: projectId,
        workspaceRoot,
        defaultModelSelection: null,
        scripts: [],
        createdAt: DateTime.formatIso(at(0)),
        updatedAt: DateTime.formatIso(at(0)),
      },
    }),
  );

const thread = (
  threadId: ThreadId,
  projectId: ProjectId = bot,
  subagentOf?: ThreadId,
): OrchestrationV2DomainEvent => ({
  id: EventId.make(`created:${threadId}`),
  type: "thread.created",
  threadId,
  providerInstanceId,
  occurredAt: at(0),
  payload: {
    createdBy: "user",
    creationSource: "web",
    id: threadId,
    projectId,
    title: threadId,
    providerInstanceId,
    modelSelection: { instanceId: providerInstanceId, model: "haiku" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    linkedPullRequest: null,
    branchPullRequest: null,
    activeProviderThreadId: null,
    lineage:
      subagentOf === undefined
        ? { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId }
        : {
            parentThreadId: subagentOf,
            relationshipToParent: "subagent",
            rootThreadId: subagentOf,
          },
    forkedFrom: null,
    createdAt: at(0),
    updatedAt: at(0),
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  },
});

interface MessageOptions {
  readonly threadId?: ThreadId;
  readonly by?: "user" | "bot" | "agent" | "system";
  readonly attachments?: ReadonlyArray<ChatAttachment>;
  readonly context?: OrchestrationMessageContext;
  readonly senderThreadId?: ThreadId;
  readonly streaming?: boolean;
  readonly runId?: RunId;
}

const message = (
  id: string,
  minute: number,
  text: string,
  options: MessageOptions = {},
): Extract<OrchestrationV2DomainEvent, { type: "message.updated" }> => {
  const by = options.by ?? "bot";
  const threadId = options.threadId ?? main;
  return {
    id: EventId.make(`message:${id}:${text.length}:${options.streaming ?? false}`),
    type: "message.updated",
    threadId,
    providerInstanceId,
    occurredAt: at(minute),
    payload: {
      createdBy: by === "bot" ? "agent" : by,
      creationSource: by === "bot" ? "provider" : by === "user" ? "mobile" : "server",
      id: MessageId.make(id),
      threadId,
      runId: options.runId ?? null,
      nodeId: null,
      role: by === "bot" ? "assistant" : "user",
      text,
      attachments: [...(options.attachments ?? [])],
      ...(options.context === undefined ? {} : { context: options.context }),
      ...(options.senderThreadId === undefined ? {} : { senderThreadId: options.senderThreadId }),
      streaming: options.streaming ?? false,
      createdAt: at(minute),
      updatedAt: at(minute),
    },
  };
};

const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const photo = (index: number): ChatAttachment => ({
  type: "image",
  id: ChatAttachmentId.make(`main-${uuid(index)}`),
  name: `photo-${index}.png`,
  mimeType: "image/png",
  sizeBytes: 4,
});
const document = (index: number, extension: string, mimeType: string): ChatAttachment => ({
  type: "file",
  id: ChatAttachmentId.make(`main-${uuid(index)}-${extension}`),
  name: `report-${index}.${extension}`,
  mimeType,
  sizeBytes: 4,
});

class DomainEvents extends Context.Service<DomainEvents, Queue.Queue<OrchestrationV2DomainEvent>>()(
  "boops/sharedContent/SharedContent.test/DomainEvents",
) {}

const layerTest = Layer.unwrap(
  Effect.gen(function* () {
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    return SharedContent.layer.pipe(
      Layer.provideMerge(Layer.succeed(DomainEvents, events)),
      Layer.provide(
        Layer.mock(Orchestrator.OrchestratorV2)({ streamDomainEvents: Stream.fromQueue(events) }),
      ),
      Layer.provideMerge(Layer.mergeAll(ProjectionStore.layer, ProjectStore.layer)),
      Layer.provideMerge(SqlitePersistence.layerMemory),
      Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "shared-content-" })),
      Layer.provideMerge(NodeServices.layer),
    );
  }),
);

const apply = (...events: ReadonlyArray<OrchestrationV2DomainEvent>) =>
  Effect.flatMap(ProjectionStore.ProjectionStoreV2, (projections) =>
    Effect.forEach(events, projections.apply, { discard: true }),
  );

const label = ({ body }: SharedContentItem) => (body.kind === "link" ? body.url : body.name);

const labels = (kind: SharedContentKind) =>
  Effect.flatMap(SharedContent.SharedContent, (shared) =>
    shared.list({ projectId: bot, kind, limit: 50 }),
  ).pipe(Effect.map(({ items }) => items.map(label)));

/** A bot with a home folder holding `files`, and the bytes of each attachment. */
const setUp = Effect.fnUntraced(function* (
  files: ReadonlyArray<string>,
  attachments: ReadonlyArray<ChatAttachment> = [],
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const home = path.join(config.baseDir, "home");
  yield* fileSystem.makeDirectory(home, { recursive: true });
  yield* fileSystem.makeDirectory(config.attachmentsDir, { recursive: true });
  for (const file of files) yield* fileSystem.writeFileString(path.join(home, file), "data");
  for (const { id, type } of attachments) {
    const extension = type === "image" ? "png" : id.split("-").at(-1);
    yield* fileSystem.writeFileString(
      path.join(config.attachmentsDir, `${id}.${extension}`),
      "data",
    );
  }
  yield* createProject(bot, home);
  yield* apply(thread(main), thread(routine), thread(helper, bot, main));
  return home;
});

it.effect("collects what every conversation of the bot shared, by kind", () =>
  Effect.gen(function* () {
    const uploads = [
      photo(1),
      document(2, "pdf", "application/pdf"),
      document(3, "mp4", "video/mp4"),
    ];
    const handedOver = document(4, "zip", "application/zip");
    const home = yield* setUp(["chart.png", "helper.png", "notes.md"], [...uploads, handedOver]);
    yield* apply(
      message("own", 1, "Look at https://example.com/trip", { by: "user", attachments: uploads }),
      message(
        "reply",
        2,
        [
          `![The chart](${home}/chart.png) and [the notes](${home}/notes.md)`,
          "See [the docs](https://docs.example.com/start).",
        ].join("\n"),
      ),
      message("digest", 3, "https://news.example.com", { threadId: routine }),
      // A helper's pictures count; the sources in its report are for the bot.
      message("report", 4, `![Mock](${home}/helper.png) from https://source.example.com`, {
        threadId: helper,
      }),
      message("hand-over", 5, "From https://internal.example.com", {
        by: "agent",
        senderThreadId: routine,
        attachments: [handedOver],
      }),
      message("telegram", 6, "https://maps.example.com", {
        by: "agent",
        context: {
          version: 1,
          chat: { channel: "telegram", senderName: "Dina" },
          records: [],
        },
      }),
    );

    assert.deepEqual(yield* labels("media"), [
      "helper.png",
      "chart.png",
      "report-3.mp4",
      "photo-1.png",
    ]);
    assert.deepEqual(yield* labels("file"), ["report-4.zip", "notes.md", "report-2.pdf"]);
    assert.deepEqual(yield* labels("link"), [
      "https://maps.example.com/",
      "https://news.example.com/",
      "https://docs.example.com/start",
      "https://example.com/trip",
    ]);
    const shared = yield* SharedContent.SharedContent;
    const links = yield* shared.list({ projectId: bot, kind: "link", limit: 50 });
    assert.deepEqual(
      links.items.map(({ sender, role }) => [sender, role]),
      [
        [{ type: "other", name: "Dina" }, "user"],
        [{ type: "bot" }, "assistant"],
        [{ type: "bot" }, "assistant"],
        [{ type: "user" }, "user"],
      ],
    );
    assert.deepEqual((yield* shared.summarize(bot)).counts, { media: 4, file: 3, link: 4 });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("leaves out what was not put in front of the user", () =>
  Effect.gen(function* () {
    const home = yield* setUp(["chart.png"]);
    const rolledBack = RunId.make("run:rolled-back");
    const asked = RunId.make("run:asked-by-bot");
    yield* apply(
      message("system", 1, "Read https://system.example.com", { by: "system" }),
      message("delegate", 2, "Check https://task.example.com", {
        by: "agent",
        threadId: helper,
        senderThreadId: main,
      }),
      message("other-bot", 3, "See https://peer.example.com", {
        by: "agent",
        runId: asked,
        context: {
          version: 1,
          bot: { projectId: ProjectId.make("other"), name: "Other", relation: "peer" },
          records: [],
        },
      }),
      message("to-other-bot", 4, "Sent https://answer.example.com", { runId: asked }),
      message(
        "code",
        5,
        `\`https://code.example.com\`, http://localhost:3000/preview, ![Shot](http://localhost:3000/a.png), ${hostedThreadLink({ environmentId: EnvironmentId.make("home"), threadId: routine })}`,
      ),
      message("reference", 6, `Look at [chart.ts](${home}/chart.ts:12) and [home](${home})`),
      message("gone", 7, `![Deleted](${home}/deleted.png)`),
      message("error", 8, 'API Error: 524 {"type":"https://errors.example.com/524"}'),
      message("undone", 9, "https://undone.example.com", { runId: rolledBack }),
    );
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO orchestration_v2_projection_runs ${sql.insert({
        run_id: rolledBack,
        thread_id: main,
        ordinal: 1,
        provider: "claude",
        provider_thread_id: null,
        status: "rolled_back",
        requested_at: DateTime.formatIso(at(9)),
        payload_json: "{}",
      })}
    `;

    assert.deepEqual(yield* labels("media"), []);
    assert.deepEqual(yield* labels("file"), []);
    assert.deepEqual(yield* labels("link"), []);
    const shared = yield* SharedContent.SharedContent;
    assert.deepEqual((yield* shared.summarize(bot)).counts, { media: 0, file: 0, link: 0 });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("counts what the bot tells the user while another bot asked for the turn", () =>
  Effect.gen(function* () {
    yield* setUp([]);
    const told = RunId.make("run:told");
    const joined = RunId.make("run:joined");
    const asks = (id: string, minute: number, runId: RunId) =>
      message(id, minute, "Any news?", {
        by: "agent",
        runId,
        context: {
          version: 1,
          bot: { projectId: ProjectId.make("other"), name: "Other", relation: "parent" },
          records: [],
        },
      });
    yield* apply(
      asks("asks-1", 1, told),
      message("answers-1", 2, "https://told.example.com", { runId: told }),
      asks("asks-2", 3, joined),
      message("before", 4, "https://before.example.com", { runId: joined }),
      message("user-joins", 5, "And for me?", { by: "user", runId: joined }),
      message("after", 6, "https://after.example.com", { runId: joined }),
    );
    assert.deepEqual(yield* labels("link"), ["https://after.example.com/"]);

    // The bot decides to tell the user after its reply was indexed.
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO orchestration_v2_projection_turn_items ${sql.insert({
        turn_item_id: "tell",
        thread_id: main,
        run_id: told,
        ordinal: 1,
        type: "dynamic_tool",
        status: "completed",
        updated_at: DateTime.formatIso(at(7)),
        payload_json: '{"toolName":"mcp__t3-code__tell_user"}',
      })}
    `;
    assert.deepEqual(yield* labels("link"), [
      "https://after.example.com/",
      "https://told.example.com/",
    ]);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("pages through everything once, showing a repeated link at its latest mention", () =>
  Effect.gen(function* () {
    yield* setUp([]);
    // Two links per message, so a page boundary also falls inside one.
    yield* apply(
      ...Array.from({ length: 12 }, (_, index) =>
        message(
          `m-${String(index).padStart(2, "0")}`,
          index,
          `https://example.com/a${index} https://example.com/b${index} https://example.com/same/`,
        ),
      ),
    );
    const shared = yield* SharedContent.SharedContent;
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = yield* shared.list({
        projectId: bot,
        kind: "link",
        limit: 5,
        ...(cursor === undefined ? {} : { cursor }),
      });
      seen.push(...page.items.map(label));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    assert.deepEqual(seen, [
      "https://example.com/same/",
      ...Array.from({ length: 12 }, (_, index) => 11 - index).flatMap((index) => [
        `https://example.com/b${index}`,
        `https://example.com/a${index}`,
      ]),
    ]);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("lists a file once when the bot hands it over and links its own copy", () =>
  Effect.gen(function* () {
    const plan = { ...document(1, "pdf", "application/pdf"), name: "plan.pdf" };
    const home = yield* setUp(["plan.pdf", "other.pdf"], [plan]);
    yield* apply(
      message("hand-over", 1, "", { by: "agent", senderThreadId: main, attachments: [plan] }),
      message("link", 2, `[plan.pdf](${home}/plan.pdf) and [other.pdf](${home}/other.pdf)`),
    );
    assert.deepEqual(yield* labels("file"), ["other.pdf", "plan.pdf"]);
    // Linked again much later, it is worth finding there too.
    yield* apply(message("later", 40, `Still current: [plan.pdf](${home}/plan.pdf)`));
    assert.deepEqual(yield* labels("file"), ["plan.pdf", "other.pdf", "plan.pdf"]);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("lists the bot's version of a file beside the one the user sent", () =>
  Effect.gen(function* () {
    const draft = { ...document(1, "pdf", "application/pdf"), name: "plan.pdf" };
    const home = yield* setUp(["plan.pdf"], [draft]);
    yield* apply(
      message("draft", 1, "Fix this", { by: "user", attachments: [draft] }),
      message("fixed", 5, `[plan.pdf](${home}/plan.pdf)`),
    );
    const shared = yield* SharedContent.SharedContent;
    const { items } = yield* shared.list({ projectId: bot, kind: "file", limit: 50 });
    assert.deepEqual(
      items.map((item) => [label(item), item.sender.type]),
      [
        ["plan.pdf", "bot"],
        ["plan.pdf", "user"],
      ],
    );
  }).pipe(Effect.provide(layerTest)),
);

it.effect("follows a message as it is written, changed and removed", () =>
  Effect.gen(function* () {
    yield* setUp([]);
    yield* apply(message("m", 1, "https://example.com/half", { streaming: true }));
    assert.deepEqual(yield* labels("link"), []);
    yield* apply(message("m", 1, "https://example.com/whole"));
    assert.deepEqual(yield* labels("link"), ["https://example.com/whole"]);
    yield* apply(message("m", 1, "Never mind"));
    assert.deepEqual(yield* labels("link"), []);
    yield* apply(message("m", 1, "https://example.com/again"));
    assert.deepEqual(yield* labels("link"), ["https://example.com/again"]);
    const sql = yield* SqlClient.SqlClient;
    yield* sql`DELETE FROM orchestration_v2_projection_messages`;
    assert.deepEqual(yield* labels("link"), []);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("sends a new summary once something is shared", () =>
  Effect.gen(function* () {
    yield* setUp([]);
    const shared = yield* SharedContent.SharedContent;
    const events = yield* DomainEvents;
    const summaries = yield* Stream.toQueue(shared.subscribeSummary(bot), { capacity: 8 });
    const first = yield* Queue.take(summaries);
    assert.deepEqual(first, {
      counts: { media: 0, file: 0, link: 0 },
      lastSharedAt: null,
      recentMedia: [],
    });

    const plain = message("plain", 1, "Nothing to see");
    const linked = message("linked", 2, "https://example.com/new");
    yield* apply(plain, linked);
    yield* Queue.offerAll(events, [plain, linked]);
    yield* TestClock.adjust("1 second");
    const second = yield* Queue.take(summaries);
    assert.deepEqual(second.counts, { media: 0, file: 0, link: 1 });
    assert.strictEqual(second.lastSharedAt, DateTime.formatIso(at(2)));
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);
