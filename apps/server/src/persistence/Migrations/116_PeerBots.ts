import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The bots each of the account's other machines last listed, so one that is offline can still be
  // written to.
  yield* sql`
    CREATE TABLE peer_bot_machines (
      environment_id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      bots_json TEXT NOT NULL
    )
  `;
  // Messages between a bot here and one on another machine. An outgoing one is kept as it will be
  // sent until the other machine takes it. `answered_by` lets a confined bot answer each once.
  yield* sql`
    CREATE TABLE peer_bot_messages (
      direction TEXT NOT NULL,
      environment_id TEXT NOT NULL,
      id TEXT NOT NULL,
      bot_project_id TEXT NOT NULL,
      peer_project_id TEXT NOT NULL,
      peer_name TEXT NOT NULL,
      request_json TEXT,
      status TEXT NOT NULL,
      note TEXT,
      sender_waits INTEGER NOT NULL DEFAULT 1,
      answered_by TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (direction, environment_id, id)
    )
  `;
  yield* sql`
    CREATE INDEX idx_peer_bot_messages_waiting
    ON peer_bot_messages (environment_id) WHERE status = 'waiting'
  `;
  yield* sql`
    CREATE INDEX idx_peer_bot_messages_pair
    ON peer_bot_messages (direction, bot_project_id, environment_id, peer_project_id)
  `;
});
