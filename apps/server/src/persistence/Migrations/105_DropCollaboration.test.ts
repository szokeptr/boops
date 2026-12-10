import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("105_DropCollaboration", (it) => {
  it.effect("drops group chats and members and keeps only the owner's rows", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 104 });
      const at = "2026-12-01T00:00:00.000Z";
      yield* sql`
        INSERT INTO rooms (room_id, title, created_by, created_at)
        VALUES ('room-1', 'Plans', 'owner', ${at})
      `;
      yield* sql`
        INSERT INTO room_participants (room_id, participant_key, joined_at)
        VALUES ('room-1', 'member:anna', ${at})
      `;
      for (const [sessionId, subject] of [
        ["owner-phone", "cloud-connect"],
        ["anna-phone", "member:anna"],
      ]) {
        yield* sql`
          INSERT INTO auth_sessions (session_id, subject, scopes, method, issued_at, expires_at)
          VALUES (${sessionId}, ${subject}, '[]', 'browser-session-cookie', ${at}, ${at})
        `;
      }
      for (const [deviceId, audience] of [
        ["owner-phone", "owner"],
        ["anna-phone", "anna"],
      ]) {
        yield* sql`
          INSERT INTO notification_device_keys (device_id, audience, public_key, updated_at)
          VALUES (${deviceId}, ${audience}, 'key', ${at})
        `;
      }
      for (const viewerKey of ["owner", "member:anna"]) {
        yield* sql`
          INSERT INTO sidebar_layouts (viewer_key, layout_json, updated_at)
          VALUES (${viewerKey}, '{"sections":[]}', ${at})
        `;
      }

      yield* runMigrations({ toMigrationInclusive: 105 });

      const tables = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master
        WHERE type = 'table'
          AND name IN ('rooms', 'room_participants', 'room_messages', 'environment_members')
      `;
      assert.deepStrictEqual(tables, []);
      const projectColumns = yield* sql<{ readonly name: string }>`
        SELECT name FROM pragma_table_info('projection_projects') WHERE name LIKE 'member%'
      `;
      assert.deepStrictEqual(projectColumns, []);
      assert.deepStrictEqual(
        yield* sql<{ readonly id: string }>`SELECT session_id AS id FROM auth_sessions`,
        [{ id: "owner-phone" }],
      );
      assert.deepStrictEqual(
        yield* sql<{ readonly id: string }>`SELECT device_id AS id FROM notification_device_keys`,
        [{ id: "owner-phone" }],
      );
      assert.deepStrictEqual(
        yield* sql<{ readonly id: string }>`SELECT viewer_key AS id FROM sidebar_layouts`,
        [{ id: "owner" }],
      );
    }),
  );
});
