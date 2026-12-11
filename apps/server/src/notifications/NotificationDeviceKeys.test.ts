import { assert, it } from "@effect/vitest";
import { NotificationDeviceId, NotificationDevicePublicKey } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as NotificationDeviceKeys from "./NotificationDeviceKeys.ts";

const key = (seed: string) => NotificationDevicePublicKey.make(seed.repeat(43).slice(0, 43));
const device = (id: string) => NotificationDeviceId.make(id);

const layer = NotificationDeviceKeys.layer.pipe(Layer.provide(SqlitePersistence.layerMemory));

it.effect("registers, updates and forgets the owner's phones", () =>
  Effect.gen(function* () {
    const keys = yield* NotificationDeviceKeys.NotificationDeviceKeys;
    yield* keys.register({ deviceId: device("phone-1"), publicKey: key("a") });
    yield* keys.register({ deviceId: device("phone-1"), publicKey: key("b") });
    assert.deepEqual(yield* keys.list(), [{ deviceId: device("phone-1"), publicKey: key("b") }]);
    yield* keys.remove(device("phone-1"));
    assert.deepEqual(yield* keys.list(), []);
  }).pipe(Effect.provide(layer)),
);

it.effect("refuses a phone past the cap but still updates a registered one", () =>
  Effect.gen(function* () {
    const keys = yield* NotificationDeviceKeys.NotificationDeviceKeys;
    for (let index = 0; index < NotificationDeviceKeys.MAX_NOTIFICATION_DEVICES; index++) {
      yield* keys.register({
        deviceId: device(`phone-${index}`),
        publicKey: key("a"),
      });
    }
    const refused = yield* keys
      .register({ deviceId: device("phone-extra"), publicKey: key("a") })
      .pipe(Effect.flip);
    assert.equal(refused.reason, "limit-reached");
    yield* keys.register({ deviceId: device("phone-0"), publicKey: key("b") });
  }).pipe(Effect.provide(layer)),
);
