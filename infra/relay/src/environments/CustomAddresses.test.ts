// @effect-diagnostics nodeBuiltinImport:off - The database under test is reached over a local socket.
import * as NodeNet from "node:net";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as PgClient from "@effect/sql-pg/PgClient";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "@effect/vitest";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Reactivity from "effect/reactivity/Reactivity";

import * as RelayConfiguration from "../Config.ts";
import * as RelayDb from "../db.ts";
import * as CustomAddresses from "./CustomAddresses.ts";
import * as ManagedEndpointAllocations from "./ManagedEndpointAllocations.ts";
import * as ManagedEndpointProvider from "./ManagedEndpointProvider.ts";
import * as ManagedTunnelLimits from "./ManagedTunnelLimits.ts";

const config = RelayConfiguration.RelayConfiguration.of({
  relayIssuer: "https://relay.example.test",
  apns: {
    environment: "sandbox",
    teamId: "team-id",
    keyId: "key-id",
    privateKey: Redacted.make("private-key"),
    bundleId: "com.t3tools.t3code.dev",
  },
  apnsDeliveryJobSigningSecret: Redacted.make("job-secret"),
  clerkSecretKey: Redacted.make("clerk-secret"),
  clerkPublishableKey: "pk_test_test",
  clerkJwtAudience: "t3-code-relay",
  cloudMintPrivateKey: Redacted.make("cloud-private-key"),
  cloudMintPublicKey: "cloud-public-key",
  managedEndpointBaseDomain: "boops.test",
  managedEndpointNamespace: "prod",
});

/** The migrated relay database, in process, behind the client production uses. */
const layerDatabase = Layer.effect(
  RelayDb.RelayDb,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const pg = yield* Effect.acquireRelease(
      Effect.promise(() => PGlite.create()),
      (database) => Effect.promise(() => database.close()),
    );
    const directory = yield* path.fromFileUrl(
      new URL("../../migrations/postgres/", import.meta.url),
    );
    for (const name of (yield* fs.readDirectory(directory)).toSorted()) {
      const migration = yield* fs.readFileString(`${directory}${name}/migration.sql`);
      yield* Effect.promise(() => pg.exec(migration));
    }
    const server = yield* Effect.acquireRelease(
      Effect.promise(
        () =>
          new Promise<NodeNet.Server>((resolve) => {
            const listening = NodeNet.createServer((socket) => {
              let turn = Promise.resolve();
              socket.on("error", () => undefined);
              socket.on("data", (message) => {
                // PGlite has no session to end on Terminate, and crashes on it.
                if (message[0] === 0x58) return;
                turn = turn.then(async () => {
                  socket.write(await pg.execProtocolRaw(new Uint8Array(message)));
                });
              });
            });
            listening.listen(0, "127.0.0.1", () => resolve(listening));
          }),
      ),
      (listening) => Effect.sync(() => void listening.close()),
    );
    const { port } = server.address() as NodeNet.AddressInfo;
    const client = yield* PgClient.makeClient({
      host: "127.0.0.1",
      port,
      username: "postgres",
      database: "postgres",
      password: Redacted.make("unused"),
      ssl: false,
    });
    return yield* PgDrizzle.makeWithDefaults().pipe(
      Effect.provideService(PgClient.PgClient, client),
    );
  }),
).pipe(Layer.provide(Reactivity.layer), Layer.provide(NodeServices.layer));

/** The tunnel zone as Cloudflare holds it: record names to targets, tunnels to routed hostnames. */
function makeZone() {
  const records = new Map<
    string,
    { readonly name: string; readonly content: string; readonly comment?: string | undefined }
  >();
  const tunnels = new Map<string, string>();
  const routes = new Map<string, ReadonlyArray<string>>();
  const zone = {
    nextId: 1,
    failing: new Set<"route" | "create" | "update" | "delete">(),
    /** DNS calls fail for chosen names only. */
    namesFail: false,
  };
  // A rate limit refuses every later call too, so clean-up fails along with what it cleans up.
  const dnsCall = <A>(
    operation: "create" | "update" | "delete",
    record: string,
    call: () => A,
  ): Effect.Effect<A, ManagedEndpointProvider.ManagedEndpointDnsClientError> =>
    Effect.suspend(() =>
      zone.failing.has(operation) ||
      (zone.namesFail && !(records.get(record)?.name ?? record).startsWith("prod-"))
        ? Effect.fail(
            new ManagedEndpointProvider.ManagedEndpointDnsClientError({
              operation: `${operation}-record`,
              dnsRecordId: record,
              cause: new Error("Cloudflare is down"),
            }),
          )
        : Effect.sync(call),
    );
  const newId = (kind: string) => `${kind}-${zone.nextId++}`;
  const layerCloudflare = Layer.merge(
    ManagedEndpointProvider.layerTunnelClient({
      get: (id) => Effect.succeed({ id, name: tunnels.get(id) ?? null }),
      list: ({ name }) =>
        Effect.sync(() => ({
          result: [...tunnels].flatMap(([id, held]) => (held === name ? [{ id, name: held }] : [])),
        })),
      create: ({ name }) =>
        Effect.sync(() => {
          const id = newId("tunnel");
          tunnels.set(id, name);
          return { id, name };
        }),
      putConfiguration: (id, { ingress }) =>
        zone.failing.has("route")
          ? Effect.fail(
              new ManagedEndpointProvider.ManagedEndpointTunnelClientError({
                operation: "put-configuration",
                tunnelId: id,
                cause: new Error("Cloudflare is down"),
              }),
            )
          : Effect.sync(() => {
              routes.set(
                id,
                ingress.flatMap((rule) => (rule.hostname === undefined ? [] : [rule.hostname])),
              );
            }),
      getConfiguration: (id) =>
        Effect.sync(() => ({
          ingress: (routes.get(id) ?? []).map((hostname) => ({
            hostname,
            service: "http://127.0.0.1:3773",
          })),
        })),
      getToken: () => Effect.succeed("token"),
      delete: (id) => Effect.sync(() => void tunnels.delete(id)),
    }),
    ManagedEndpointProvider.layerDnsClient({
      listRecords: (hostname) =>
        Effect.sync(() =>
          [...records].flatMap(([id, { name, comment = null }]) =>
            name === hostname ? [{ id, comment }] : [],
          ),
        ),
      createRecord: ({ name, content, comment }) =>
        dnsCall("create", name, () => {
          const id = newId("record");
          records.set(id, { name, content, comment });
          return { id };
        }),
      updateRecord: (id, { name, content, comment }) =>
        records.has(id)
          ? dnsCall("update", id, () => void records.set(id, { name, content, comment }))
          : Effect.fail(
              new ManagedEndpointProvider.ManagedEndpointDnsClientError({
                operation: "update-record",
                dnsRecordId: id,
                cause: { _tag: "NotFound" },
              }),
            ),
      deleteRecord: (id) => dnsCall("delete", id, () => void records.delete(id)),
    }),
  );
  return {
    zone,
    records,
    tunnels,
    routes,
    layerCloudflare,
    target: (name: string) =>
      [...records.values()].find((record) => record.name === name)?.content ?? null,
  };
}

const origin = { localHttpHost: "127.0.0.1", localHttpPort: 3773 };
const laptop = { userId: "peter", environmentId: "laptop" };
const desktop = { userId: "peter", environmentId: "desktop" };
const stranger = { userId: "sam", environmentId: "laptop" };

const relay = Effect.gen(function* () {
  const cloudflare = makeZone();
  const services = yield* Layer.build(
    ManagedEndpointProvider.layer.pipe(
      Layer.provide(CustomAddresses.layer),
      Layer.provide(ManagedEndpointAllocations.layer),
      Layer.provide(layerDatabase),
      Layer.provide(cloudflare.layerCloudflare),
      Layer.provide(RelayConfiguration.layer(config)),
      Layer.provide(
        Layer.mock(ManagedTunnelLimits.ManagedTunnelLimits)({
          withCapacity: (_machine, reserve) => reserve,
        }),
      ),
      Layer.provide(NodeCrypto.layer),
    ),
  );
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider.pipe(
    Effect.provideContext(services),
  );
  const link = (machine: typeof laptop) =>
    provider
      .provision({ ...machine, origin })
      .pipe(Effect.map((result) => new URL(result.endpoint.httpBaseUrl).host));
  return { ...cloudflare, provider, link };
});

const named = (label: string | null, ...previousLabels: ReadonlyArray<string>) => ({
  status: "ok",
  domain: "boops.test",
  label,
  previousLabels,
});
const refused = (reason: string) => ({ status: "refused", reason });

describe("custom addresses", () => {
  it.live("renaming keeps two earlier names open, and giving up frees them all", () =>
    Effect.gen(function* () {
      const { provider, link, routes, target, records } = yield* relay;
      const generated = yield* link(laptop);
      yield* link(stranger);
      const use = (label: string | null) => provider.customAddress({ ...laptop, label });
      const served = () => [...routes.values()][0];
      expect(yield* provider.customAddress(laptop)).toEqual(named(null));

      expect(yield* use("one")).toEqual(named("one"));
      expect(served()).toEqual([generated, "one.boops.test"]);
      expect(target("one.boops.test")).toBe(target(generated));

      yield* use("two");
      expect(yield* use("three")).toEqual(named("three", "two", "one"));
      expect(yield* use("four")).toEqual(named("four", "three", "two"));
      expect(served()).toEqual([
        generated,
        "four.boops.test",
        "three.boops.test",
        "two.boops.test",
      ]);
      // Closed, but still nobody else's.
      expect(target("one.boops.test")).toBeNull();
      expect(yield* provider.customAddress({ ...stranger, label: "one" })).toEqual(
        refused("taken"),
      );

      expect(yield* use("one")).toEqual(named("one", "four", "three"));
      expect(yield* use(null)).toEqual(named(null));
      expect(served()).toEqual([generated]);
      expect(records.size).toBe(2);
      expect(yield* provider.customAddress({ ...stranger, label: "one" })).toEqual(named("one"));
    }).pipe(Effect.scoped),
  );

  it.live("an account keeps a dozen names at most", () =>
    Effect.gen(function* () {
      const { provider, link } = yield* relay;
      yield* link(laptop);
      yield* link(stranger);
      for (let index = 0; index < 13; index++) {
        yield* provider.customAddress({ ...laptop, label: `name-${index}` });
      }
      const wants = (label: string) => provider.customAddress({ ...stranger, label });
      expect(yield* wants("name-0")).toEqual(named("name-0"));
      expect(yield* wants("name-1")).toEqual(refused("taken"));
    }).pipe(Effect.scoped),
  );

  it.live("a name belongs to one machine, and moves within an account only after an unlink", () =>
    Effect.gen(function* () {
      const { provider, link, target } = yield* relay;
      yield* link(laptop);
      yield* link(desktop);
      yield* link(stranger);
      const use = (machine: typeof laptop, label: string) =>
        provider.customAddress({ ...machine, label });

      yield* use(laptop, "peter");
      expect(yield* use(stranger, "peter")).toEqual(refused("taken"));
      expect(yield* use(desktop, "peter")).toEqual(refused("other_machine"));
      expect(yield* use(laptop, "relay")).toEqual(refused("reserved"));

      yield* provider.deprovision(laptop);
      expect(target("peter.boops.test")).toBeNull();
      expect(yield* use(stranger, "peter")).toEqual(refused("taken"));
      expect(yield* use(desktop, "peter")).toEqual(named("peter"));
    }).pipe(Effect.scoped),
  );

  it.live("never touches a record the zone itself uses, even for a name already held", () =>
    Effect.gen(function* () {
      const { provider, link, records, target, routes } = yield* relay;
      const generated = yield* link(laptop);
      records.set("zone-1", { name: "chat.boops.test", content: "pages.example" });
      expect(yield* provider.customAddress({ ...laptop, label: "chat" })).toEqual(refused("taken"));

      yield* provider.customAddress({ ...laptop, label: "forum-hu" });
      yield* provider.deprovision(laptop);
      records.set("zone-2", { name: "forum-hu.boops.test", content: "pages.example" });
      yield* link(laptop);
      expect(target("forum-hu.boops.test")).toBe("pages.example");
      expect([...routes.values()].at(-1)).toEqual([generated]);
      expect(yield* provider.customAddress(laptop)).toEqual(named(null));
      yield* provider.deprovision(laptop);
      expect(target("forum-hu.boops.test")).toBe("pages.example");
    }).pipe(Effect.scoped),
  );

  it.live("a replaced tunnel and a relink both bring the name back", () =>
    Effect.gen(function* () {
      const { provider, link, routes, target, tunnels } = yield* relay;
      const generated = yield* link(laptop);
      yield* provider.customAddress({ ...laptop, label: "peter" });

      yield* provider.release(laptop);
      expect(tunnels.size).toBe(0);
      yield* link(laptop);
      const [replacement] = tunnels.keys();
      expect(target("peter.boops.test")).toBe(`${replacement}.cfargotunnel.com`);
      expect(routes.get(replacement!)).toEqual([generated, "peter.boops.test"]);

      yield* provider.deprovision(laptop);
      yield* link(laptop);
      const [relinked] = tunnels.keys();
      expect(target("peter.boops.test")).toBe(`${relinked}.cfargotunnel.com`);
      expect(yield* provider.customAddress(laptop)).toEqual(named("peter"));
    }).pipe(Effect.scoped),
  );

  it.live("a machine comes online without a name whose DNS fails, and gets it back later", () =>
    Effect.gen(function* () {
      const { provider, link, routes, target, tunnels, zone } = yield* relay;
      const generated = yield* link(laptop);
      yield* provider.customAddress({ ...laptop, label: "peter" });
      yield* provider.release(laptop);

      zone.namesFail = true;
      expect(yield* link(laptop)).toBe(generated);
      const [tunnelId] = tunnels.keys();
      expect(target(generated)).toBe(`${tunnelId}.cfargotunnel.com`);
      expect(routes.get(tunnelId!)).toEqual([generated]);
      expect(yield* provider.customAddress(laptop)).toEqual(named(null));

      zone.namesFail = false;
      yield* provider.reconcileOrigin({
        ...laptop,
        tunnelId: tunnelId!,
        origin,
        endpoint: {
          httpBaseUrl: `https://${generated}/`,
          wsBaseUrl: `wss://${generated}/ws`,
          providerKind: "cloudflare_tunnel",
        },
      });
      expect(routes.get(tunnelId!)).toEqual([generated, "peter.boops.test"]);
      expect(target("peter.boops.test")).toBe(`${tunnelId}.cfargotunnel.com`);
    }).pipe(Effect.scoped),
  );

  it.live.each(["create", "route"] as const)(
    "a rename that fails at %s changes nothing, and the name stays free",
    (operation) =>
      Effect.gen(function* () {
        const { provider, link, zone, routes, target } = yield* relay;
        const generated = yield* link(laptop);
        yield* link(stranger);
        yield* provider.customAddress({ ...laptop, label: "before" });

        zone.failing = new Set([operation, "delete"]);
        yield* provider.customAddress({ ...laptop, label: "after" }).pipe(Effect.flip);
        zone.failing.clear();
        expect(yield* provider.customAddress(laptop)).toEqual(named("before"));
        expect([...routes.values()][0]).toEqual([generated, "before.boops.test"]);
        expect(target("before.boops.test")).toBe(target(generated));
        expect(yield* provider.customAddress({ ...stranger, label: "after" })).toEqual(
          named("after"),
        );
      }).pipe(Effect.scoped),
  );
});
