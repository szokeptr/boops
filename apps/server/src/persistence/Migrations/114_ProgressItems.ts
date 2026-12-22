import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // A bot updates its item by `item_key`; `ended_at` is null while the work is open.
  yield* sql`
    CREATE TABLE progress_items (
      item_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      ended_at TEXT,
      tracked_json TEXT NOT NULL,
      UNIQUE (project_id, item_key)
    )
  `;
});
