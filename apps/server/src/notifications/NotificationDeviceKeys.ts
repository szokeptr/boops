/**
 * Phones' X25519 keys, so bot reply previews can be sealed to them; see `notificationKeys.ts` in
 * contracts.
 */
import {
  type NotificationDeviceId,
  type NotificationDevicePublicKey,
  NotificationKeysError,
  type NotificationsRegisterDeviceKeyInput,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

/** Matches the relay's cap on previews per published state. */
export const MAX_NOTIFICATION_DEVICES = 20;

// Every phone is the owner's; the column outlives the removed invited members.
const OWNER_AUDIENCE = "owner";

export interface NotificationDeviceKey {
  readonly deviceId: NotificationDeviceId;
  readonly publicKey: NotificationDevicePublicKey;
}

const persistence = (cause: unknown) => new NotificationKeysError({ reason: "persistence", cause });

export class NotificationDeviceKeys extends Context.Service<
  NotificationDeviceKeys,
  {
    readonly register: (
      input: NotificationsRegisterDeviceKeyInput,
    ) => Effect.Effect<void, NotificationKeysError>;
    readonly remove: (deviceId: NotificationDeviceId) => Effect.Effect<void, NotificationKeysError>;
    readonly list: () => Effect.Effect<ReadonlyArray<NotificationDeviceKey>, NotificationKeysError>;
  }
>()("boops/notifications/NotificationDeviceKeys") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const register: NotificationDeviceKeys["Service"]["register"] = Effect.fn(
    "NotificationDeviceKeys.register",
  )(function* (input) {
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const others = yield* sql<{ readonly count: number }>`
            SELECT COUNT(*) AS count FROM notification_device_keys
            WHERE device_id <> ${input.deviceId}
          `;
          if ((others[0]?.count ?? 0) >= MAX_NOTIFICATION_DEVICES) {
            return yield* new NotificationKeysError({ reason: "limit-reached" });
          }
          yield* sql`
            INSERT INTO notification_device_keys (device_id, audience, public_key, updated_at)
            VALUES (${input.deviceId}, ${OWNER_AUDIENCE}, ${input.publicKey}, ${updatedAt})
            ON CONFLICT (device_id) DO UPDATE SET
              public_key = excluded.public_key,
              updated_at = excluded.updated_at
          `;
        }),
      )
      .pipe(Effect.catchTags({ SqlError: (cause) => Effect.fail(persistence(cause)) }));
  });

  const remove: NotificationDeviceKeys["Service"]["remove"] = Effect.fn(
    "NotificationDeviceKeys.remove",
  )(function* (deviceId) {
    yield* sql`DELETE FROM notification_device_keys WHERE device_id = ${deviceId}`.pipe(
      Effect.mapError(persistence),
    );
  });

  const list: NotificationDeviceKeys["Service"]["list"] = Effect.fn("NotificationDeviceKeys.list")(
    function* () {
      return yield* sql<NotificationDeviceKey>`
      SELECT device_id AS "deviceId", public_key AS "publicKey"
      FROM notification_device_keys
      ORDER BY updated_at DESC, device_id
      LIMIT ${MAX_NOTIFICATION_DEVICES}
    `.pipe(NodeSqliteClient.readOnly, Effect.mapError(persistence));
    },
  );

  return NotificationDeviceKeys.of({ register, remove, list });
});

export const layer = Layer.effect(NotificationDeviceKeys, make);
