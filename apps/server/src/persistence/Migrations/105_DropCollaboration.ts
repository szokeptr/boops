import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Group chats and invited members were removed; their threads go through `RemovedCollaborationSweep`.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DROP TABLE IF EXISTS room_messages`;
  yield* sql`DROP TABLE IF EXISTS room_participants`;
  yield* sql`DROP TABLE IF EXISTS rooms`;
  yield* sql`DROP TABLE IF EXISTS environment_members`;
  yield* sql`ALTER TABLE projection_projects DROP COLUMN member_ids`;
  yield* sql`ALTER TABLE projection_projects DROP COLUMN member_connection_ids`;
  yield* sql`DELETE FROM auth_sessions WHERE subject LIKE 'member:%'`;
  yield* sql`DELETE FROM auth_pairing_links WHERE subject LIKE 'member:%'`;
  yield* sql`DELETE FROM notification_device_keys WHERE audience <> 'owner'`;
  yield* sql`DELETE FROM sidebar_layouts WHERE viewer_key <> 'owner'`;
});
