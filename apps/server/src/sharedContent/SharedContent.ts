/**
 * Everything shared with a bot or by it, across its conversations: photos, videos, files and links.
 * Triggers note which messages changed (see migration 115); reading a bot's shared content first
 * indexes the ones it has waiting.
 */
import {
  OrchestrationV2ConversationMessageJson,
  type ProjectId,
  SharedContentBody,
  SharedContentError,
  type SharedContentItem,
  type SharedContentKind,
  type SharedContentListInput,
  type SharedContentPage,
  SharedContentSender,
  type SharedContentSummary,
  type MessageId,
  type ThreadId,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import { resolveAttachmentPathById } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { shownMessageCondition } from "../orchestration-v2/messageSearchIndex.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import { toldUserCondition } from "../orchestration-v2/ProjectionStore.ts";
import { sharedContentOf } from "./sharedContentItems.ts";
import { videoDurationMs } from "./videoDuration.ts";

export class SharedContent extends Context.Service<
  SharedContent,
  {
    /** One page of a kind, newest first, leaving out files that are gone. */
    readonly list: (
      input: SharedContentListInput,
    ) => Effect.Effect<SharedContentPage, SharedContentError>;
    readonly summarize: (
      projectId: ProjectId,
    ) => Effect.Effect<SharedContentSummary, SharedContentError>;
    /** The bot's summary now, then again whenever something shared changes it. */
    readonly subscribeSummary: (
      projectId: ProjectId,
    ) => Stream.Stream<SharedContentSummary, SharedContentError>;
  }
>()("boops/sharedContent/SharedContent") {}

const INDEX_BATCH = 100;
/** Nine columns each, well under what one SQLite statement can bind. */
const INSERT_ROWS = 500;
const RECENT_MEDIA = 8;
const MAX_READ = 500;
const FILE_CHECKS = 16;
const HANDED_OVER_SECONDS = 600;
/** A reply that shares several things lands as several events. */
const CHANGE_SETTLE = "400 millis";

interface PendingRow {
  readonly messageId: string;
  readonly threadId: string;
  readonly revision: number;
  readonly createdAt: string | null;
  readonly payload: string | null;
  readonly helper: number;
  readonly cwd: string | null;
  readonly sentByOwnThread: number;
}

interface ItemRow {
  readonly messageId: string;
  readonly position: number;
  readonly threadId: string;
  readonly dedupeKey: string;
  readonly sharedAt: string;
  readonly role: "user" | "assistant";
  readonly sender: string;
  readonly body: string;
}

const Cursor = Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String, Schema.Number]));
const decodeCursor = Schema.decodeEffect(Cursor);
const encodeCursor = Schema.encodeSync(Cursor);
const encodeRevisions = Schema.encodeSync(
  Schema.fromJsonString(Schema.Array(Schema.Tuple([Schema.String, Schema.Number]))),
);
const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2ConversationMessageJson),
);
const SenderJson = Schema.fromJsonString(SharedContentSender);
const BodyJson = Schema.fromJsonString(SharedContentBody);
const decodeSender = Schema.decodeUnknownOption(SenderJson);
const decodeBody = Schema.decodeUnknownOption(BodyJson);
const encodeSender = Schema.encodeSync(SenderJson);
const encodeBody = Schema.encodeSync(BodyJson);

interface IndexedItem extends Record<string, string | number> {
  readonly message_id: string;
  readonly position: number;
  readonly thread_id: string;
  readonly kind: SharedContentKind;
  readonly dedupe_key: string;
  readonly shared_at: string;
  readonly role: "user" | "assistant";
  readonly sender_json: string;
  readonly body_json: string;
}

function indexedItems(row: PendingRow): ReadonlyArray<IndexedItem> {
  const message = row.payload === null ? null : Option.getOrNull(decodeMessage(row.payload));
  if (message === null || row.createdAt === null) return [];
  const { createdAt } = row;
  const shared = sharedContentOf(message, {
    id: row.threadId,
    helper: row.helper === 1,
    cwd: row.cwd ?? undefined,
    sentByOwnThread: row.sentByOwnThread === 1,
  });
  if (shared === null) return [];
  const sender = encodeSender(shared.sender);
  return shared.things.map(({ dedupeKey, body }, position) => ({
    message_id: row.messageId,
    position,
    thread_id: row.threadId,
    kind: body.kind,
    dedupe_key: dedupeKey,
    shared_at: createdAt,
    role: shared.role,
    sender_json: sender,
    body_json: encodeBody(body),
  }));
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const config = yield* ServerConfig.ServerConfig;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const indexLock = yield* Semaphore.make(1);

  const loadPending = (projectId: ProjectId) => sql<PendingRow>`
    SELECT pending.message_id AS "messageId", pending.thread_id AS "threadId", pending.revision,
      messages.created_at AS "createdAt", messages.payload_json AS payload,
      json_extract(threads.payload_json, '$.lineage.relationshipToParent') IS 'subagent' AS helper,
      COALESCE(
        json_extract(threads.payload_json, '$.worktreePath'), projects.workspace_root
      ) AS cwd,
      EXISTS (
        SELECT 1 FROM orchestration_v2_projection_threads AS sender
        WHERE sender.thread_id = json_extract(messages.payload_json, '$.senderThreadId')
          AND sender.thread_id <> threads.thread_id AND sender.project_id = threads.project_id
      ) AS "sentByOwnThread"
    FROM orchestration_v2_projection_threads AS threads
    INNER JOIN shared_content_pending AS pending ON pending.thread_id = threads.thread_id
    LEFT JOIN projection_projects AS projects ON projects.project_id = threads.project_id
    LEFT JOIN orchestration_v2_projection_messages AS messages
      ON messages.message_id = pending.message_id
    WHERE threads.project_id = ${projectId}
    LIMIT ${INDEX_BATCH}
  `;

  const saveIndexed = Effect.fn("SharedContent.saveIndexed")(function* (
    pending: ReadonlyArray<PendingRow>,
    items: ReadonlyArray<IndexedItem>,
  ) {
    const read = encodeRevisions(pending.map((row) => [row.messageId, row.revision]));
    yield* sql`
      DELETE FROM shared_content_items
      WHERE message_id IN (SELECT value ->> 0 FROM json_each(${read}))
    `;
    for (const chunk of Arr.chunksOf(items, INSERT_ROWS)) {
      yield* sql`INSERT INTO shared_content_items ${sql.insert(chunk)}`;
    }
    // A message that changed since it was read has a newer revision and stays pending.
    yield* sql`
      DELETE FROM shared_content_pending
      WHERE (message_id, revision) IN (SELECT value ->> 0, value ->> 1 FROM json_each(${read}))
    `;
  }, sql.withTransaction);

  const indexPending = Effect.fn("SharedContent.indexPending")(
    function* (projectId: ProjectId) {
      for (;;) {
        const rows = yield* NodeSqliteClient.readOnly(loadPending(projectId));
        if (rows.length === 0) return;
        yield* saveIndexed(rows, rows.flatMap(indexedItems));
        if (rows.length < INDEX_BATCH) return;
      }
    },
    indexLock.withPermit,
    Effect.mapError((cause) => new SharedContentError({ operation: "index", cause })),
  );

  // A bot often hands a file over and links its own copy beside it; the one handed over stays.
  const handedOverToo = sql`(
    items.dedupe_key LIKE 'path:%' AND EXISTS (
      SELECT 1 FROM shared_content_items AS sent
      INNER JOIN orchestration_v2_projection_messages AS messages
        ON messages.message_id = sent.message_id
      WHERE sent.thread_id = items.thread_id AND sent.kind = items.kind
        AND sent.dedupe_key LIKE 'attachment:%'
        AND json_extract(sent.sender_json, '$.type') = 'bot'
        AND json_extract(sent.body_json, '$.name') = json_extract(items.body_json, '$.name')
        AND abs(unixepoch(sent.shared_at) - unixepoch(items.shared_at)) < ${HANDED_OVER_SECONDS}
        AND ${shownMessageCondition(sql)}
    )
  )`;

  // The conversation folds away what a bot writes while another bot has the turn, unless it tells
  // the user, or the user joins in. The bot can decide that after its reply, so this is asked late.
  const answersAnotherBot = sql`(
    messages.role = 'assistant' AND (
      SELECT json_extract(asks.payload_json, '$.context.bot.relation') IS NOT NULL
      FROM orchestration_v2_projection_messages AS asks
      WHERE asks.run_id = messages.run_id AND asks.role = 'user'
        AND asks.created_at <= messages.created_at
        AND COALESCE(json_extract(asks.payload_json, '$.context.bot.relation'), 'peer')
          IN ('parent', 'child', 'peer')
      ORDER BY asks.created_at DESC, asks.message_id DESC
      LIMIT 1
    ) IS 1 AND NOT ${toldUserCondition(sql, "messages")}
  )`;

  // Each link or file once, at its last mention.
  const latestItems = (projectId: ProjectId, kind: SharedContentKind | null) => sql`
    SELECT * FROM (
      SELECT items.message_id, items.position, items.thread_id, items.kind, items.dedupe_key,
        items.shared_at, items.role, items.sender_json, items.body_json,
        ROW_NUMBER() OVER (
          PARTITION BY items.dedupe_key
          ORDER BY items.shared_at DESC, items.message_id DESC, items.position DESC
        ) AS mention
      FROM orchestration_v2_projection_threads AS threads
      INNER JOIN shared_content_items AS items ON items.thread_id = threads.thread_id
      INNER JOIN orchestration_v2_projection_messages AS messages
        ON messages.message_id = items.message_id
      WHERE threads.project_id = ${projectId}
        AND threads.deleted_at IS NULL
        AND ${kind === null ? sql`TRUE` : sql`items.kind = ${kind}`}
        AND ${shownMessageCondition(sql)}
        AND NOT ${handedOverToo}
        AND NOT ${answersAnotherBot}
    )
    WHERE mention = 1
  `;

  const loadItems = (input: {
    readonly projectId: ProjectId;
    readonly kind: SharedContentKind;
    readonly before: typeof Cursor.Type | null;
    readonly limit: number;
  }) => sql<ItemRow>`
    WITH latest AS (${latestItems(input.projectId, input.kind)})
    SELECT message_id AS "messageId", position, thread_id AS "threadId",
      dedupe_key AS "dedupeKey", shared_at AS "sharedAt", role, sender_json AS sender, body_json AS body
    FROM latest
    WHERE ${
      input.before === null
        ? sql`TRUE`
        : sql`(shared_at, message_id, position) < (${input.before[0]}, ${input.before[1]}, ${input.before[2]})`
    }
    ORDER BY shared_at DESC, message_id DESC, position DESC
    LIMIT ${input.limit}
  `;

  const filePathOf = (body: SharedContentBody) => {
    if (body.kind === "link" || body.source.type === "url") return undefined;
    return body.source.type === "path"
      ? body.source.path
      : resolveAttachmentPathById({
          attachmentsDir: config.attachmentsDir,
          attachmentId: body.source.attachmentId,
        });
  };

  /** Null when the file is gone, or is a folder, so there is nothing to open. */
  const fileSize = (path: string) =>
    fileSystem.stat(path).pipe(
      Effect.map((info) => (info.type === "File" ? Number(info.size) : null)),
      Effect.orElseSucceed(() => null),
    );

  const durationOf = (path: string) =>
    videoDurationMs(path).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem));

  const toItem = Effect.fnUntraced(function* (row: ItemRow) {
    const sender = decodeSender(row.sender);
    const body = decodeBody(row.body);
    if (Option.isNone(sender) || Option.isNone(body)) return null;
    const path = filePathOf(body.value);
    const sizeBytes = path === undefined || path === null ? null : yield* fileSize(path);
    if (path !== undefined && sizeBytes === null) return null;
    const isVideo = body.value.kind === "media" && body.value.mediaType === "video";
    return {
      id: row.dedupeKey,
      threadId: row.threadId as ThreadId,
      messageId: row.messageId as MessageId,
      sharedAt: row.sharedAt,
      sender: sender.value,
      role: row.role,
      sizeBytes,
      durationMs: isVideo && path ? yield* durationOf(path) : null,
      body: body.value,
    } satisfies SharedContentItem;
  });

  const loadPage = Effect.fn("SharedContent.loadPage")(function* (input: {
    readonly projectId: ProjectId;
    readonly kind: SharedContentKind;
    readonly before: typeof Cursor.Type | null;
    readonly limit: number;
  }) {
    const items: SharedContentItem[] = [];
    let before = input.before;
    // Files that are gone leave a page short, so read on until it is full, more at a time.
    for (let batch = input.limit; ; batch = Math.min(batch * 4, MAX_READ)) {
      const rows = yield* NodeSqliteClient.readOnly(
        loadItems({ ...input, before, limit: batch + 1 }),
      );
      const loaded = yield* Effect.forEach(rows.slice(0, batch), toItem, {
        concurrency: FILE_CHECKS,
      });
      for (const [index, item] of loaded.entries()) {
        const { sharedAt, messageId, position } = rows[index]!;
        before = [sharedAt, messageId, position];
        if (item === null) continue;
        items.push(item);
        if (items.length === input.limit) {
          const more = index + 1 < rows.length;
          return { items, nextCursor: more ? encodeCursor(before) : null };
        }
      }
      if (rows.length <= batch) return { items, nextCursor: null };
    }
  });

  const list = Effect.fn("SharedContent.list")(function* (input: SharedContentListInput) {
    yield* indexPending(input.projectId);
    return yield* Effect.gen(function* () {
      const before = input.cursor === undefined ? null : yield* decodeCursor(input.cursor);
      return yield* loadPage({ ...input, before });
    }).pipe(Effect.mapError((cause) => new SharedContentError({ operation: "list", cause })));
  });

  const summarize = Effect.fn("SharedContent.summarize")(function* (projectId: ProjectId) {
    yield* indexPending(projectId);
    return yield* Effect.gen(function* () {
      const rows = yield* NodeSqliteClient.readOnly(sql<{
        readonly kind: SharedContentKind;
        readonly path: string | null;
        readonly count: number;
        readonly lastSharedAt: string;
      }>`
        WITH latest AS (${latestItems(projectId, null)})
        SELECT kind, json_extract(body_json, '$.source.path') AS path, COUNT(*) AS count,
          MAX(shared_at) AS "lastSharedAt"
        FROM latest GROUP BY kind, path
      `);
      const counts = { media: 0, file: 0, link: 0 };
      yield* Effect.forEach(
        rows,
        // Bots can delete what they linked; uploads stay.
        Effect.fnUntraced(function* ({ kind, path, count }) {
          if (path === null || (yield* fileSize(path)) !== null) counts[kind] += count;
        }),
        { concurrency: FILE_CHECKS, discard: true },
      );
      const recent = yield* loadPage({
        projectId,
        kind: "media",
        before: null,
        limit: RECENT_MEDIA,
      });
      const lastSharedAt = rows.reduce<string | null>(
        (last, row) => (last === null || row.lastSharedAt > last ? row.lastSharedAt : last),
        null,
      );
      return { counts, lastSharedAt, recentMedia: recent.items };
    }).pipe(Effect.mapError((cause) => new SharedContentError({ operation: "summarize", cause })));
  });

  const isThreadOf = (projectId: ProjectId, threadId: ThreadId) =>
    sql`
      SELECT 1 FROM orchestration_v2_projection_threads
      WHERE thread_id = ${threadId} AND project_id = ${projectId}
    `.pipe(Effect.map((rows) => rows.length > 0));

  const subscribeSummary = (projectId: ProjectId) =>
    orchestrator.streamDomainEvents.pipe(
      Stream.filter(
        (event) =>
          (event.type === "message.updated" && !event.payload.streaming) ||
          (event.type === "run.updated" &&
            (event.payload.status === "rolled_back" || event.payload.status === "cancelled")) ||
          event.type === "thread.deleted",
      ),
      Stream.filterEffect((event) => isThreadOf(projectId, event.threadId)),
      Stream.debounce(CHANGE_SETTLE),
      Stream.mapError((cause) => new SharedContentError({ operation: "summarize", cause })),
      Stream.map(() => undefined),
      Stream.merge(Stream.succeed(undefined)),
      Stream.mapEffect(() => summarize(projectId)),
      Stream.changesWith((left, right) => JSON.stringify(left) === JSON.stringify(right)),
    );

  return SharedContent.of({ list, summarize, subscribeSummary });
});

export const layer = Layer.effect(SharedContent, make);
