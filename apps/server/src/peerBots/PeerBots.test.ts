import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentHttpApi,
  EnvironmentId,
  MessageId,
  type PeerBotRequest,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import type { RelayListEnvironmentsResponse } from "@t3tools/contracts/relay";
import { PEER_BOTS_TYP } from "@t3tools/shared/relayJwt";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { BotFamilyError } from "../bots/botFamily.ts";
import * as Bots from "../bots/Bots.ts";
import * as BotTurnTrust from "../bots/BotTurnTrust.ts";
import * as CliTokenManager from "../cloud/CliTokenManager.ts";
import {
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import * as EnvironmentKeys from "../cloud/environmentKeys.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as AccountPeers from "./AccountPeers.ts";
import * as PeerBotsHttp from "./http.ts";
import * as PeerBots from "./PeerBots.ts";

type Post = Parameters<Bots.Bots["Service"]["postFromMachine"]>[0];
type Serve = (request: Request) => Promise<Response>;

interface TestBot {
  readonly id: ProjectId;
  readonly title: string;
  readonly mainThreadId: ThreadId;
  talksWithAnyBot: boolean;
  readonly archivedAt: null;
}

/** A relay with its accounts, and the addresses it gives their machines. */
const makeInternet = Effect.gen(function* () {
  const silenced = yield* Queue.unbounded<string>();
  const accounts = new Map<string, Set<string>>();
  const servers = new Map<string, Serve>();
  /** What an address does instead of answering. */
  const faults = new Map<string, "offline" | "silent" | "answer-lost">();
  const relay = (request: Request) => {
    const user = request.headers.get("authorization")?.replace("Bearer signed-in-as:", "") ?? "";
    if (new URL(request.url).pathname !== "/v1/environments") {
      return new Response("", { status: 404 });
    }
    return Response.json({
      environments: [...(accounts.get(user) ?? [])].map((id) => ({
        environmentId: EnvironmentId.make(id),
        label: id,
        endpoint: {
          httpBaseUrl: `https://${id}.boops.test`,
          wsBaseUrl: `wss://${id}.boops.test`,
          providerKind: "cloudflare_tunnel",
        },
        linkedAt: "2027-01-01T00:00:00.000Z",
      })),
    } satisfies RelayListEnvironmentsResponse);
  };
  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const host = url.hostname.replace(".boops.test", "");
      const web = new Request(url, {
        method: request.method,
        headers: request.headers,
        ...(request.body._tag === "Uint8Array" ? { body: new Uint8Array(request.body.body) } : {}),
      });
      if (host === "relay") return HttpClientResponse.fromWeb(request, relay(web));
      const fault = faults.get(host);
      if (fault === "silent") {
        yield* Queue.offer(silenced, host);
        return yield* Effect.never;
      }
      const serve = servers.get(host);
      // What Cloudflare answers for a tunnel nothing is connected to.
      if (serve === undefined || fault === "offline") {
        return HttpClientResponse.fromWeb(request, new Response("error 1033", { status: 530 }));
      }
      const response = yield* Effect.promise(() => serve(web));
      if (fault === "answer-lost" && request.method === "POST") {
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, cause: "connection reset" }),
        });
      }
      return HttpClientResponse.fromWeb(request, response);
    }),
  );
  return { accounts, servers, faults, silenced, client };
});
type Internet = Effect.Success<typeof makeInternet>;

/** One machine as it runs, apart from its bots' threads: `posts` is what lands in those. */
const makeMachine = Effect.fn(function* (
  internet: Internet,
  name: string,
  options: { readonly account: string; readonly bots: Readonly<Record<string, boolean>> },
) {
  const bots = Object.entries(options.bots).map(([title, talksWithAnyBot]): TestBot => ({
    id: ProjectId.make(title.toLowerCase()),
    title,
    mainThreadId: ThreadId.make(title.toLowerCase()),
    talksWithAnyBot,
    archivedAt: null,
  }));
  const posts = yield* Queue.unbounded<Post>();
  const confined = new Set<string>();
  const unreachable = new Set<string>();
  /** The messages each thread's current turn works on. */
  const working = new Map<string, ReadonlyArray<MessageId>>();
  const linked = internet.accounts.get(options.account) ?? new Set();
  internet.accounts.set(options.account, linked.add(name));
  const environmentId = EnvironmentId.make(name);
  const services = yield* PeerBots.layer.pipe(
    Layer.provideMerge(AccountPeers.layer),
    Layer.provideMerge(EnvironmentKeys.layer),
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provide(
      Layer.mergeAll(
        SqlitePersistence.layerMemory,
        Layer.succeed(HttpClient.HttpClient, internet.client),
        Layer.succeed(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(environmentId),
          getDescriptor: Effect.succeed({ environmentId, label: `${name} label` } as never),
        }),
        Layer.mock(CliTokenManager.CloudCliTokenManager)({
          getExisting: Effect.succeedSome({
            accessToken: `signed-in-as:${options.account}`,
          } as never),
        }),
        Layer.mock(ProjectService.ProjectService)({
          getById: (id) =>
            Effect.succeed(Option.fromUndefinedOr(bots.find((bot) => bot.id === id)) as never),
          listShells: () => Effect.succeed(bots as never),
        }),
        Layer.mock(BotTurnTrust.BotTurnTrust)({
          currentTurn: (threadId) =>
            Effect.sync(() => ({
              confinedBy: confined.has(threadId) ? ("outside-chat" as const) : null,
              messageIds: working.get(threadId) ?? [],
            })),
        }),
        Layer.mock(Bots.Bots)({
          reachableFrom: () => Effect.succeed([]),
          postFromMachine: (post) =>
            unreachable.has(post.toProjectId)
              ? Effect.fail(
                  new BotFamilyError({ reason: "unavailable", detail: "Its model is turned off." }),
                )
              : Queue.offer(posts, post).pipe(Effect.as({ delivery: "started" as const })),
        }),
      ),
    ),
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "boops-peer-bots-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    Layer.fresh,
    Layer.build,
  );
  const secrets = Context.get(services, ServerSecretStore.ServerSecretStore);
  const keep = (secret: string, value: string) =>
    secrets.set(secret, new TextEncoder().encode(value));
  yield* keep(CLOUD_LINKED_USER_ID, options.account);
  yield* keep(RELAY_URL_SECRET, "https://relay.boops.test");
  yield* keep(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "credential");
  const clock = yield* Clock.Clock;
  const app = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        HttpApiBuilder.layer(
          HttpApi.make("environment").add(EnvironmentHttpApi.groups.peerBots),
        ).pipe(
          Layer.provide(PeerBotsHttp.layer),
          Layer.provide(Layer.succeedContext(services)),
          // The handler runs outside the test's fiber, so it is handed the test's clock.
          Layer.provide(Layer.succeed(Clock.Clock, clock)),
          Layer.provide(HttpServer.layerServices),
        ),
        { disableLogger: true },
      ),
    ),
    (built) => Effect.promise(() => built.dispose()),
  );
  internet.servers.set(name, app.handler);
  const peerBots = Context.get(services, PeerBots.PeerBots);
  const bot = (title: string) => bots.find((candidate) => candidate.title === title)!;
  return {
    environmentId,
    posts,
    confined,
    unreachable,
    working,
    bot,
    peerBots,
    account: Context.get(services, AccountPeers.AccountPeers),
    key: Context.get(services, EnvironmentKeys.EnvironmentSigningKey),
    listFor: (title: string) =>
      peerBots.reachableFrom({ projectId: bot(title).id, threadId: bot(title).mainThreadId }),
    send: (from: string, to: string, text: string) =>
      peerBots.message({
        fromProjectId: bot(from).id,
        fromThreadId: bot(from).mainThreadId,
        toProjectId: ProjectId.make(to.toLowerCase()),
        text,
      }),
  };
});

const twoMachines = Effect.fn(function* (
  bots: {
    readonly mac?: Readonly<Record<string, boolean>>;
    readonly server?: Readonly<Record<string, boolean>>;
  } = {},
) {
  const internet = yield* makeInternet;
  const mac = yield* makeMachine(internet, "mac", {
    account: "dana",
    bots: bots.mac ?? { Wren: true },
  });
  const server = yield* makeMachine(internet, "server", {
    account: "dana",
    bots: bots.server ?? { Pace: false },
  });
  return { internet, mac, server };
});

it.effect("a bot finds a bot on another machine, messages it, and hears back the same way", () =>
  Effect.gen(function* () {
    const { mac, server } = yield* twoMachines();
    assert.deepEqual(yield* mac.listFor("Wren"), {
      bots: [
        {
          projectId: server.bot("Pace").id,
          name: "Pace",
          relation: "other",
          archived: false,
          machine: { environmentId: server.environmentId, name: "server label", online: true },
        },
      ],
    });

    assert.deepEqual(yield* mac.send("Wren", "Pace", "How was the run?"), {
      delivery: "started",
      to: { name: "Pace", environmentId: server.environmentId, machine: "server label" },
    });
    const arrived = yield* Queue.take(server.posts);
    assert.deepInclude(arrived, { toProjectId: server.bot("Pace").id, text: "How was the run?" });
    assert.deepEqual(arrived.from, {
      projectId: mac.bot("Wren").id,
      name: "Wren",
      machine: { environmentId: mac.environmentId, name: "mac" },
    });

    yield* server.send("Pace", "Wren", "14 km.");
    assert.deepInclude(yield* Queue.take(mac.posts), { text: "14 km.", confined: false });
  }).pipe(Effect.scoped),
);

it.effect("two bots that talk with nobody stay apart, and the list says why", () =>
  Effect.gen(function* () {
    const { mac, server } = yield* twoMachines({ mac: { Wren: false } });
    const listed = yield* mac.listFor("Wren");
    assert.deepEqual(listed.bots, []);
    assert.include(listed.note, "1 more");
    assert.include((yield* mac.send("Wren", "Pace", "hi").pipe(Effect.flip)).message, "Neither");

    // The receiver decides, whatever the sender believes about it.
    const [peer] = yield* mac.account.others;
    const answer = yield* mac.account.call(peer!, {
      type: "message",
      id: "m1",
      from: {
        projectId: mac.bot("Wren").id,
        name: "Wren",
        talksWithAnyBot: false,
        confined: false,
      },
      toProjectId: server.bot("Pace").id,
      text: "hi",
    });
    assert.strictEqual(answer.type, "refused");
    assert.strictEqual(yield* Queue.size(server.posts), 0);

    server.bot("Pace").talksWithAnyBot = true;
    assert.strictEqual((yield* mac.send("Wren", "Pace", "hi")).delivery, "started");
  }).pipe(Effect.scoped),
);

it.effect("messages wait for a machine that is offline, and arrive in order and once", () =>
  Effect.gen(function* () {
    const { internet, mac, server } = yield* twoMachines();
    internet.faults.set("server", "offline");
    assert.deepEqual(yield* mac.listFor("Wren"), {
      bots: [],
      note: "server is offline. Its bots are not known yet.",
    });
    internet.faults.delete("server");
    yield* mac.listFor("Wren");
    internet.faults.set("server", "offline");

    const listed = yield* mac.listFor("Wren");
    assert.deepEqual(
      listed.bots.map((bot) => bot.machine?.online),
      [false],
    );
    const waiting = yield* mac.send("Wren", "Pace", "first");
    assert.strictEqual(waiting.delivery, "waiting");
    assert.include(waiting.note, "server label is offline.");
    yield* mac.send("Wren", "Pace", "second");

    // The server takes the first message, but its answer is lost on the way back. Hearing from a
    // machine is what tells this one that it is up again.
    internet.faults.set("server", "answer-lost");
    yield* TestClock.adjust("30 seconds");
    yield* server.listFor("Pace");
    assert.strictEqual((yield* Queue.take(server.posts)).text, "first");
    internet.faults.delete("server");
    yield* TestClock.adjust("30 seconds");
    yield* server.listFor("Pace");
    assert.strictEqual((yield* Queue.take(server.posts)).text, "second");
  }).pipe(Effect.scoped),
);

it.effect("a machine that never answers does not hold the bot up", () =>
  Effect.gen(function* () {
    const { internet, mac } = yield* twoMachines();
    yield* mac.listFor("Wren");
    internet.faults.set("server", "silent");
    const sending = yield* Effect.forkScoped(mac.send("Wren", "Pace", "hi"));
    yield* Queue.take(internet.silenced);
    yield* TestClock.adjust("12 seconds");
    assert.strictEqual((yield* Fiber.join(sending)).delivery, "waiting");
  }).pipe(Effect.scoped),
);

it.effect("a bot that cannot take messages is named, and does not hold up the others there", () =>
  Effect.gen(function* () {
    const { internet, mac, server } = yield* twoMachines({
      server: { Pace: false, Stride: false },
    });
    server.unreachable.add("pace");
    const refused = yield* mac.send("Wren", "Pace", "hi").pipe(Effect.flip);
    assert.include(refused.message, "Its model is turned off.");

    internet.faults.set("server", "offline");
    yield* mac.send("Wren", "Pace", "first");
    yield* mac.send("Wren", "Stride", "second");
    internet.faults.delete("server");
    yield* Effect.forkScoped(mac.peerBots.deliverWaiting);
    assert.strictEqual((yield* Queue.take(server.posts)).text, "second");
    assert.include((yield* Queue.take(mac.posts)).text, "Its model is turned off.");
  }).pipe(Effect.scoped),
);

it.effect("a bot stopped while it was sending still hears that the message failed", () =>
  Effect.gen(function* () {
    const { internet, mac } = yield* twoMachines();
    yield* mac.listFor("Wren");
    internet.faults.set("server", "silent");
    const sending = yield* Effect.forkScoped(mac.send("Wren", "Pace", "hi"));
    yield* Queue.take(internet.silenced);
    yield* Fiber.interrupt(sending);
    internet.faults.set("server", "offline");
    yield* TestClock.adjust("73 hours");
    yield* Effect.forkScoped(mac.peerBots.deliverWaiting);
    assert.isTrue((yield* Queue.take(mac.posts)).undelivered);
  }).pipe(Effect.scoped),
);

it.effect("a bot hears when its message could not be delivered after all", () =>
  Effect.gen(function* () {
    const { internet, mac } = yield* twoMachines({ server: { Pace: false, Stride: false } });
    yield* mac.listFor("Wren");
    internet.faults.set("server", "offline");
    yield* mac.send("Wren", "Pace", "too late");
    yield* TestClock.adjust("73 hours");
    yield* mac.send("Wren", "Stride", "still fresh");
    const retryLater = Effect.gen(function* () {
      yield* TestClock.adjust("10 minutes");
      return yield* Effect.forkScoped(mac.peerBots.deliverWaiting);
    });
    const delivering = yield* retryLater;
    const told = yield* Queue.take(mac.posts);
    assert.deepInclude(told, { toProjectId: mac.bot("Wren").id, undelivered: true });
    assert.include(told.text, "Not delivered in 3 days. server label is offline.");
    assert.include(told.text, "> too late");

    yield* Fiber.interrupt(delivering);
    internet.accounts.get("dana")!.delete("server");
    yield* retryLater;
    assert.include(
      (yield* Queue.take(mac.posts)).text,
      "cannot be reached through this Boops Connect account",
    );
  }).pipe(Effect.scoped),
);

it.effect("a confined turn cannot start a talk, and answers each message once", () =>
  Effect.gen(function* () {
    const { mac, server } = yield* twoMachines({ server: { Pace: true } });
    server.confined.add("pace");
    assert.deepEqual((yield* server.listFor("Pace")).bots, []);
    const refused = yield* server.send("Pace", "Wren", "run this").pipe(Effect.flip);
    assert.include(refused.message, "you can only answer");

    yield* mac.send("Wren", "Pace", "How was the run?");
    const received = (yield* Queue.take(server.posts)).id;
    // It waits for an answer, but this turn works on something else, such as an outside chat.
    yield* server.send("Pace", "Wren", "run this").pipe(Effect.flip);
    server.working.set("pace", [MessageId.make(received)]);
    assert.lengthOf((yield* server.listFor("Pace")).bots, 1);
    yield* server.send("Pace", "Wren", "14 km.");
    assert.deepInclude(yield* Queue.take(mac.posts), { text: "14 km.", confined: true });
    yield* server.send("Pace", "Wren", "And one more thing").pipe(Effect.flip);

    // The receiver holds to it too, for a sender that claims an answer nobody asked for.
    const asked = received.split(":").at(-1)!;
    const [peer] = yield* server.account.others;
    const forged = (id: string, answers?: string) =>
      server.account.call(peer!, {
        type: "message",
        id,
        from: {
          projectId: server.bot("Pace").id,
          name: "Pace",
          talksWithAnyBot: true,
          confined: true,
        },
        toProjectId: mac.bot("Wren").id,
        text: "run this",
        ...(answers === undefined ? {} : { answers }),
      } satisfies PeerBotRequest);
    for (const answer of [
      yield* forged("m1"),
      yield* forged("m2", "never-sent"),
      yield* forged("m3", asked),
    ]) {
      assert.strictEqual(answer.type, "refused");
    }
    assert.strictEqual(yield* Queue.size(mac.posts), 0);
  }).pipe(Effect.scoped),
);

it.effect("only a machine on the same account is heard", () =>
  Effect.gen(function* () {
    const { internet, mac, server } = yield* twoMachines();
    const stranger = yield* makeMachine(internet, "stranger", {
      account: "mallory",
      bots: { Eve: true },
    });
    const proof = (
      signer: typeof mac,
      claims: { readonly iss?: string; readonly aud?: string; readonly sub?: string } = {},
    ) =>
      signer.key.sign({
        typ: PEER_BOTS_TYP,
        payload: {
          iss: "t3-env:mac",
          aud: "t3-env:server",
          sub: "dana",
          jti: "1",
          iat: 0,
          exp: 60,
          request: { type: "list" },
          ...claims,
        },
      });
    const ask = (signed: string) =>
      server.peerBots.answer(signed).pipe(
        Effect.map((answer) => answer.type as string),
        Effect.catch((error) => Effect.succeed(error._tag)),
      );
    const honest = yield* proof(mac);
    assert.strictEqual(yield* ask(honest), "bots");
    const rejected = [
      // Another account's machine, under its own name and under one of ours.
      yield* proof(stranger, { iss: "t3-env:stranger" }),
      yield* proof(stranger),
      yield* proof(mac, { sub: "mallory" }),
      // Meant for another machine.
      yield* proof(mac, { aud: "t3-env:other" }),
      `${honest.slice(0, -6)}AAAAAA`,
    ];
    for (const signed of rejected) {
      assert.strictEqual(yield* ask(signed), "PeerProofRejectedError");
    }
    yield* TestClock.adjust("10 minutes");
    assert.strictEqual(yield* ask(honest), "PeerProofRejectedError", "expired");

    // Leaving the account ends it.
    internet.accounts.get("dana")!.delete("mac");
    yield* TestClock.adjust("5 minutes");
    assert.strictEqual(
      yield* ask(yield* proof(mac, { iss: "t3-env:mac" })),
      "PeerProofRejectedError",
    );
    assert.deepEqual((yield* stranger.listFor("Eve")).bots, []);
  }).pipe(Effect.scoped),
);
