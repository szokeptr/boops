import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { type ConnectAddress as ConnectAddressState, ProjectId } from "@t3tools/contracts";
import type {
  RelayCustomAddressRequest,
  RelayCustomAddressResponse,
} from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Artifacts from "../artifacts/Artifacts.ts";
import * as ArtifactShares from "../artifacts/ArtifactShares.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as HtmlRender from "../htmlRender/HtmlRender.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as OrchestrationEventStore from "../persistence/OrchestrationEventStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as ConnectAddress from "./ConnectAddress.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "./config.ts";
import * as EnvironmentKeys from "./environmentKeys.ts";
import { CloudManagedEndpointRuntime } from "./ManagedEndpointRuntime.ts";

const generated = "prod-0123456789abcdef.boops.test";

/** A linked machine whose tunnel serves whatever names the relay last answered with. */
const linkedMachine = Effect.gen(function* () {
  const customHostnames = yield* Ref.make<ReadonlyArray<string>>([]);
  const nextHostnames = yield* Ref.make<ReadonlyArray<string> | null>(null);
  const inspected = yield* Queue.unbounded<void>();
  const requests: Array<RelayCustomAddressRequest> = [];
  const relay = {
    answer: (_request: RelayCustomAddressRequest): Response => new Response(null, { status: 404 }),
  };
  const services = yield* Layer.build(
    ConnectAddress.layer.pipe(
      Layer.provideMerge(ArtifactShares.layer),
      Layer.provideMerge(Artifacts.layer),
      Layer.provide(
        Layer.mergeAll(
          SqlitePersistence.layerMemory,
          Layer.mock(CloudManagedEndpointRuntime)({
            // New routes reach the connector a moment after the relay answers: the first look after
            // a change still sees the old ones.
            inspectConnector: Effect.gen(function* () {
              const names = yield* Ref.get(customHostnames);
              const next = yield* Ref.getAndSet(nextHostnames, null);
              if (next !== null) yield* Ref.set(customHostnames, next);
              yield* Queue.offer(inspected, undefined);
              return {
                pid: 1,
                readyConnections: 1,
                hostname: generated,
                customHostnames: names,
                protocol: "http2",
              };
            }),
          }),
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.gen(function* () {
                const body = request.body;
                assert(body._tag === "Uint8Array");
                const payload = JSON.parse(
                  new TextDecoder().decode(body.body),
                ) as RelayCustomAddressRequest;
                requests.push(payload);
                const response = relay.answer(payload);
                if (payload.label !== undefined && response.ok) {
                  const answer = yield* Effect.promise(
                    () => response.clone().json() as Promise<RelayCustomAddressResponse>,
                  );
                  if (answer.status === "ok") {
                    yield* Ref.set(
                      nextHostnames,
                      [answer.label, ...answer.previousLabels]
                        .filter((name) => name !== null)
                        .map((name) => `${name}.${answer.domain}`),
                    );
                  }
                }
                return HttpClientResponse.fromWeb(request, response);
              }),
            ),
          ),
          Layer.mock(ScheduledTaskService.ScheduledTaskService)({ onArtifactDeleted: Effect.void }),
          Layer.mock(HtmlRender.HtmlRender)({
            prepare: (html) => Effect.succeed(html),
            thumbnails: () => Effect.succeedNone,
          }),
          Layer.mock(ProjectService.ProjectService)({
            getById: () => Effect.succeedSome({ deletedAt: null } as never),
          }),
          Layer.mock(Orchestrator.OrchestratorV2)({}),
          Layer.mock(OrchestrationEventStore.OrchestrationEventStore)({
            latestApplicationSequence: Effect.succeed(0),
            streamApplicationEvents: () => Stream.never,
          }),
          EnvironmentKeys.layer,
          ServerEnvironment.layer,
        ),
      ),
      Layer.provideMerge(ServerSecretStore.layer),
      Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "connect-address-" })),
      Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    ),
  );
  const { address, artifacts, shares, secrets } = yield* Effect.all({
    address: ConnectAddress.ConnectAddress,
    artifacts: Artifacts.Artifacts,
    shares: ArtifactShares.ArtifactShares,
    secrets: ServerSecretStore.ServerSecretStore,
  }).pipe(Effect.provideContext(services));
  for (const [name, value] of [
    [CLOUD_ENDPOINT_RUNTIME_CONFIG, "{}"],
    [RELAY_URL_SECRET, "https://relay.boops.test"],
    [CLOUD_LINKED_USER_ID, "user-1"],
    [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "credential"],
  ] as const) {
    yield* secrets.set(name, new TextEncoder().encode(value));
  }
  const share = Effect.gen(function* () {
    const artifact = yield* artifacts.publish({
      projectId: ProjectId.make("bot-1"),
      threadId: null,
      html: "<title>Groceries</title>",
      sourcePath: null,
      title: undefined,
      description: undefined,
      artifactId: undefined,
    });
    yield* shares.setSharing({ artifactId: artifact.id, visibility: "public" });
    return artifact.id;
  });
  const linkHost = (id: Artifacts.StoredArtifact["id"]) =>
    artifacts.get(id).pipe(Effect.map((artifact) => new URL(artifact.share!.url).host));
  /** Saves a name, letting time pass while the change waits for its route. */
  const set = Effect.fnUntraced(function* (label: string | null) {
    yield* Queue.clear(inspected);
    const saving = yield* Effect.forkChild(address.set({ label }));
    yield* Queue.take(inspected);
    yield* TestClock.adjust("500 millis");
    yield* Fiber.join(saving);
  });
  return { address, relay, requests, share, linkHost, set, secrets, inspected };
});

const ok = (label: string | null, previousLabels: ReadonlyArray<string> = []) =>
  Response.json({ status: "ok", domain: "boops.test", label, previousLabels });

it.effect("shared links follow the chosen name, and go back when it is given up", () =>
  Effect.gen(function* () {
    const { relay, requests, share, linkHost, set } = yield* linkedMachine;
    const before = yield* share;
    assert.strictEqual(yield* linkHost(before), generated);

    relay.answer = (request) => ok(request.label ?? null);
    yield* set(" Peter ");
    assert.strictEqual(requests.at(-1)?.label, "peter");
    assert.strictEqual(yield* linkHost(before), "peter.boops.test");
    assert.strictEqual(yield* linkHost(yield* share), "peter.boops.test");

    yield* set(null);
    assert.isNull(requests.at(-1)?.label);
    assert.strictEqual(yield* linkHost(before), generated);
  }).pipe(Effect.scoped),
);

it.effect("two overlapping changes end on the later one", () =>
  Effect.gen(function* () {
    const { address, relay, share, linkHost, inspected } = yield* linkedMachine;
    const artifact = yield* share;
    yield* Queue.clear(inspected);
    relay.answer = (request) => ok(request.label ?? null);
    const first = yield* Effect.forkChild(address.set({ label: "peter" }));
    yield* Queue.take(inspected);
    const second = yield* Effect.forkChild(address.set({ label: "szoke" }));
    yield* TestClock.adjust("500 millis");
    yield* Fiber.join(first);
    yield* Queue.clear(inspected);
    yield* Queue.take(inspected);
    yield* TestClock.adjust("500 millis");
    yield* Fiber.join(second);
    assert.strictEqual(yield* linkHost(artifact), "szoke.boops.test");
  }).pipe(Effect.scoped),
);

it.effect("a refused name changes nothing, and a bad one never reaches the relay", () =>
  Effect.gen(function* () {
    const { address, relay, requests, share, linkHost } = yield* linkedMachine;
    const artifact = yield* share;

    const reserved = yield* address.set({ label: "relay" }).pipe(Effect.flip);
    assert.strictEqual(reserved.reason, "reserved");
    assert.lengthOf(requests, 0);

    relay.answer = () => Response.json({ status: "refused", reason: "taken" });
    const taken = yield* address.set({ label: "peter" }).pipe(Effect.flip);
    assert.strictEqual(taken.reason, "taken");
    assert.strictEqual(yield* linkHost(artifact), generated);
  }).pipe(Effect.scoped),
);

it.effect("stays off with a relay that has no names", () =>
  Effect.gen(function* () {
    const { address } = yield* linkedMachine;
    const [first] = yield* address.observe.pipe(Stream.take(1), Stream.runCollect);
    assert.deepEqual(first, { status: "off" });
  }).pipe(Effect.scoped),
);

it.effect("asks again until the relay answers, then follows changes and a new link", () =>
  Effect.gen(function* () {
    const { address, relay, set, secrets } = yield* linkedMachine;
    relay.answer = () => new Response("down", { status: 503 });
    const states = yield* Queue.unbounded<ConnectAddressState>();
    yield* address.observe.pipe(
      Stream.runForEach((state) => Queue.offer(states, state)),
      Effect.forkScoped,
    );
    assert.deepEqual(yield* Queue.take(states), { status: "unreachable" });

    relay.answer = (request) => ok(request.label ?? "peter");
    yield* TestClock.adjust("30 seconds");
    const ready = { status: "ready", domain: "boops.test", previousLabels: [] } as const;
    assert.deepEqual(yield* Queue.take(states), { ...ready, label: "peter" });

    yield* set("szoke");
    assert.deepEqual(yield* Queue.take(states), { ...ready, label: "szoke" });

    relay.answer = () => ok("other-account");
    yield* secrets.set(CLOUD_LINKED_USER_ID, new TextEncoder().encode("user-2"));
    yield* TestClock.adjust("5 seconds");
    assert.deepEqual(yield* Queue.take(states), { ...ready, label: "other-account" });
  }).pipe(Effect.scoped),
);
