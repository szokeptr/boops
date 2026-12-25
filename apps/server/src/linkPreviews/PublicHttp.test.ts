// @effect-diagnostics nodeBuiltinImport:off - a real socket proves nothing reached this machine.
import type * as NodeDns from "node:dns";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import type * as NodeOS from "node:os";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Response } from "undici";

import * as PublicHttp from "./PublicHttp.ts";

const REQUEST = { accept: "*/*", maxBytes: 16, timeout: "5 seconds" } as const;

/** Answers each address from a table, and records what was asked for. */
const site = (answers: Record<string, () => Response>) => {
  const asked: Array<string> = [];
  const http = PublicHttp.make((url) => {
    asked.push(url);
    return Promise.resolve(answers[url]?.() ?? new Response(null, { status: 404 }));
  });
  return { http, asked };
};
const redirect = (location: string) => () =>
  new Response(null, { status: 302, headers: { location } });

/** A name server that gives every name the same addresses. */
const resolvesTo = (...addresses: ReadonlyArray<string>) =>
  ((_host: string, _options: unknown, callback: (...result: ReadonlyArray<unknown>) => void) =>
    callback(
      null,
      addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    )) as unknown as typeof NodeDns.lookup;

/** A machine with a public IPv6 address, as most homes and rented servers have. */
const publicNetwork = (): ReturnType<typeof NodeOS.networkInterfaces> => ({
  lo0: [
    {
      address: "::1",
      netmask: "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      family: "IPv6",
      mac: "00:00:00:00:00:00",
      internal: true,
      cidr: "::1/128",
      scopeid: 0,
    },
  ],
  en0: [
    {
      address: "2a02:ab88:1:2:3:4:5:6",
      netmask: "ffff:ffff:ffff:ffff::",
      family: "IPv6",
      mac: "00:00:00:00:00:00",
      internal: false,
      cidr: "2a02:ab88:1:2:3:4:5:6/64",
      scopeid: 0,
    },
  ],
});

describe("PublicHttp", () => {
  it.effect("follows redirects and says where they ended", () =>
    Effect.gen(function* () {
      const { http } = site({
        "https://short.example.com/a": redirect("//www.example.com/b"),
        "https://www.example.com/b": () =>
          new Response("page", { headers: { "content-type": "Text/HTML" } }),
      });
      const response = yield* http.get({ ...REQUEST, url: "https://short.example.com/a" });
      assert.strictEqual(response.url.href, "https://www.example.com/b");
      assert.strictEqual(response.contentType, "text/html");
      assert.strictEqual(new TextDecoder().decode(response.bytes), "page");
    }),
  );

  it.effect.each([
    "http://127.0.0.1:3773/api",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::ffff:192.168.0.1]/",
    "http://router.local/",
    "https://www.example.com:8443/",
    "file:///etc/passwd",
  ])("does not follow a redirect to %s", (location) =>
    Effect.gen(function* () {
      const { http, asked } = site({ "https://www.example.com/a": redirect(location) });
      const error = yield* Effect.flip(http.get({ ...REQUEST, url: "https://www.example.com/a" }));
      assert.strictEqual(error.reason, "not-public");
      assert.deepStrictEqual(asked, ["https://www.example.com/a"]);
    }),
  );

  it.effect("gives up on a redirect loop", () =>
    Effect.gen(function* () {
      const { http } = site({ "https://www.example.com/a": redirect("/a") });
      const error = yield* Effect.flip(http.get({ ...REQUEST, url: "https://www.example.com/a" }));
      assert.strictEqual(error.reason, "too-many-redirects");
    }),
  );

  it.effect("stops reading at the limit, and keeps what a page's head already gave", () =>
    Effect.gen(function* () {
      const { http } = site({ "https://www.example.com/a": () => new Response("x".repeat(17)) });
      const url = "https://www.example.com/a";
      const error = yield* Effect.flip(http.get({ ...REQUEST, url }));
      assert.strictEqual(error.reason, "too-large");
      const cut = yield* http.get({ ...REQUEST, url, enough: () => false });
      assert.isAtMost(cut.bytes.length, REQUEST.maxBytes);
    }),
  );

  it.live.each([
    ["this machine", ["127.0.0.1"]],
    ["the local network", ["192.168.1.1"]],
    ["a public and a private address", ["93.184.215.14", "127.0.0.1"]],
    ["this machine over IPv6", ["::1"]],
    ["a neighbour of this machine on its public network", ["2a02:ab88:1:2::1"]],
    ["a cloud host's own service, translated to IPv6", ["64:ff9b::a83f:8110"]],
  ] as const)("never opens a socket to a name that resolves to %s", ([, addresses]) =>
    Effect.gen(function* () {
      let connections = 0;
      const server = yield* Effect.acquireRelease(
        Effect.callback<NodeHttp.Server>((resume) => {
          const started = NodeHttp.createServer((_request, response) => response.end("secret"));
          started.on("connection", () => (connections += 1));
          started.listen(0, "127.0.0.1", () => resume(Effect.succeed(started)));
        }),
        (started) => Effect.sync(() => started.close()),
      );
      // Asked without the port check, so only what the name resolves to can stop it.
      const fetch = PublicHttp.makePublicFetch(resolvesTo(...addresses), publicNetwork);
      const { port } = server.address() as NodeNet.AddressInfo;
      const failure = yield* Effect.flip(
        Effect.tryPromise(() => fetch(`http://rebind.example.com:${port}/`, {})),
      );
      assert.include(String((failure.cause as Error).cause), "not-public");
      assert.strictEqual(connections, 0);
    }).pipe(Effect.scoped),
  );

  it.each(["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"])(
    "lets a name that resolves to %s through",
    (address) => {
      const answers: Array<unknown> = [];
      const lookup = PublicHttp.publicLookup(resolvesTo(address), publicNetwork);
      lookup("www.example.com", {}, (error, found) => answers.push(error, found));
      assert.deepStrictEqual(answers, [null, address]);
    },
  );

  it.live("does not connect to its own public network by address either", () =>
    Effect.gen(function* () {
      const fetch = PublicHttp.makePublicFetch(resolvesTo("93.184.215.14"), publicNetwork);
      const failure = yield* Effect.flip(
        Effect.tryPromise(() => fetch("http://[2a02:ab88:1:2::1]/", {})),
      );
      assert.include(String(failure.cause), "not-public");
    }),
  );
});
