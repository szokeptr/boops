import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * What messages share, for a bot's Shared content. Reading Markdown needs JavaScript, so triggers
 * only note which messages changed and SharedContent.ts indexes them when someone looks. Every
 * writer is covered, and a streaming message costs nothing until it is done.
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // `dedupe_key` is the same for every mention of one link or file.
  yield* sql`
    CREATE TABLE shared_content_items (
      message_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      thread_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      shared_at TEXT NOT NULL,
      role TEXT NOT NULL,
      sender_json TEXT NOT NULL,
      body_json TEXT NOT NULL,
      PRIMARY KEY (message_id, position)
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE INDEX idx_shared_content_items_thread
    ON shared_content_items (thread_id, kind, shared_at)
  `;
  // `revision` rises when a waiting message changes again, so indexing the old text leaves it waiting.
  yield* sql`
    CREATE TABLE shared_content_pending (
      message_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1
    ) WITHOUT ROWID
  `;
  yield* sql`CREATE INDEX idx_shared_content_pending_thread ON shared_content_pending (thread_id)`;

  const mayShare = (row: string) =>
    sql.literal(`(
      json_array_length(${row}.payload_json, '$.attachments') > 0
      OR instr(json_extract(${row}.payload_json, '$.text'), '](') > 0
      OR instr(json_extract(${row}.payload_json, '$.text'), '://') > 0
      OR instr(json_extract(${row}.payload_json, '$.text'), 'www.') > 0
    )`);

  yield* sql`
    INSERT INTO shared_content_pending (message_id, thread_id)
    SELECT message_id, thread_id FROM orchestration_v2_projection_messages AS messages
    WHERE streaming = 0 AND ${mayShare("messages")}
  `;
  yield* sql`
    CREATE TRIGGER shared_content_message_insert
    AFTER INSERT ON orchestration_v2_projection_messages
    WHEN new.streaming = 0 AND ${mayShare("new")}
    BEGIN
      INSERT INTO shared_content_pending (message_id, thread_id)
      VALUES (new.message_id, new.thread_id)
      ON CONFLICT (message_id) DO UPDATE SET
        thread_id = new.thread_id, revision = revision + 1;
    END
  `;
  yield* sql`
    CREATE TRIGGER shared_content_message_update
    AFTER UPDATE ON orchestration_v2_projection_messages
    WHEN new.streaming = 0
      AND (
        old.streaming IS NOT new.streaming
        OR old.thread_id IS NOT new.thread_id
        OR json_extract(old.payload_json, '$.text') IS NOT json_extract(new.payload_json, '$.text')
        OR json_extract(old.payload_json, '$.attachments')
          IS NOT json_extract(new.payload_json, '$.attachments')
      )
      AND (
        ${mayShare("new")}
        OR EXISTS (SELECT 1 FROM shared_content_items WHERE message_id = new.message_id)
      )
    BEGIN
      INSERT INTO shared_content_pending (message_id, thread_id)
      VALUES (new.message_id, new.thread_id)
      ON CONFLICT (message_id) DO UPDATE SET
        thread_id = new.thread_id, revision = revision + 1;
    END
  `;
  yield* sql`
    CREATE TRIGGER shared_content_message_delete
    AFTER DELETE ON orchestration_v2_projection_messages
    BEGIN
      DELETE FROM shared_content_items WHERE message_id = old.message_id;
      DELETE FROM shared_content_pending WHERE message_id = old.message_id;
    END
  `;
});
