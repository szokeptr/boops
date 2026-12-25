import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { Response } from "undici";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as LinkPreviews from "./LinkPreviews.ts";
import * as PublicHttp from "./PublicHttp.ts";

/** A 200 by 100 PNG as far as its header goes, which is all this reads. */
const PNG = Uint8Array.from(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52].concat([
    0, 0, 0, 200, 0, 0, 0, 100, 8, 6, 0, 0, 0,
  ]),
);

const html = (head: string, status = 200) =>
  new Response(`<html><head>${head}</head><body>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
const json = (body: unknown) => new Response(JSON.stringify(body));
const png = () => new Response(PNG);

/** Runs against a table of addresses. The machine's image tools write "small" to their output. */
const run = <A, E>(
  site: Record<string, () => Response>,
  body: (context: {
    readonly asked: Array<string>;
    /** Another server start over the same saved files. */
    readonly restart: <B, F>(
      effect: Effect.Effect<B, F, LinkPreviews.LinkPreviews>,
    ) => Effect.Effect<B, F>;
  }) => Effect.Effect<A, E, LinkPreviews.LinkPreviews>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "link-previews-" });
    const asked: Array<string> = [];
    const http = PublicHttp.make((url) => {
      asked.push(url);
      return Promise.resolve(site[url]?.() ?? new Response(null, { status: 404 }));
    });
    const makeLayer = () =>
      Layer.fresh(LinkPreviews.layer).pipe(
        Layer.provide(Layer.succeed(PublicHttp.PublicHttp, http)),
        Layer.provide(
          Layer.mock(ProcessRunner.ProcessRunner)({
            run: ({ args }) =>
              fileSystem.writeFileString(args.at(-1)!, "small").pipe(
                Effect.as({
                  stdout: "",
                  stderr: "",
                  code: null,
                  timedOut: false,
                  stdoutTruncated: false,
                  stderrTruncated: false,
                  stdoutInvalidUtf8: false,
                  stderrInvalidUtf8: false,
                }),
                Effect.orDie,
              ),
          }),
        ),
        Layer.provide(ServerConfig.layerTest(process.cwd(), directory)),
        Layer.provide(Layer.succeed(HostProcess.Platform, "linux")),
        Layer.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
      );
    return yield* body({
      asked,
      restart: (effect) => effect.pipe(Effect.provide(makeLayer()), Effect.orDie),
    }).pipe(Effect.provide(makeLayer()));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const get = (url: string) =>
  Effect.gen(function* () {
    const previews = yield* LinkPreviews.LinkPreviews;
    return yield* previews.get(url);
  });

const SMALL_PHOTO = { kind: "photo", dataUrl: "data:image/jpeg;base64,c21hbGw=" } as const;
const SMALL_ICON = { kind: "icon", dataUrl: "data:image/png;base64,c21hbGw=" } as const;

describe("LinkPreviews", () => {
  it.effect("reads a page's title and picture, whatever order and quotes its tags use", () =>
    run(
      {
        "https://www.example.com/a": () =>
          html(
            `<!-- <meta property="og:title" content="Old"> --><title>Site</title>
             <script>"<meta property='og:title' content='Script'>"</script>
             <meta content='Dinner &amp; a film &#x2014; "tonight"' property='og:title'>
             <meta name=og:image content=/img/cover.png>`,
          ),
        "https://www.example.com/img/cover.png": png,
      },
      () =>
        Effect.gen(function* () {
          assert.deepStrictEqual(yield* get("https://www.example.com/a"), {
            title: 'Dinner & a film — "tonight"',
            byline: null,
            image: SMALL_PHOTO,
            complete: true,
          });
        }),
    ),
  );

  it.effect("reads on past a tag with a stray quote, and takes a photo for a photo", () =>
    run(
      {
        "https://mastodon.example.com/a": () =>
          html(
            `<meta name="description" content="The "world's best" pizza"><title>Pizza</title>
             <meta property="og:image" content="https://files.mastodon.social/social-dinner.png">`,
          ),
        "https://files.mastodon.social/social-dinner.png": png,
      },
      () =>
        Effect.gen(function* () {
          const { title, image } = yield* get("https://mastodon.example.com/a");
          assert.deepStrictEqual([title, image], ["Pizza", SMALL_PHOTO]);
        }),
    ),
  );

  it.effect("asks a site once, and keeps the answer across a restart", () =>
    run({ "https://www.example.com/a": () => html("<title>Kept</title>") }, ({ asked, restart }) =>
      Effect.gen(function* () {
        yield* get("https://www.example.com/a");
        const first = asked.length;
        yield* get("https://www.example.com/a");
        const kept = yield* restart(get("https://www.example.com/a"));
        assert.strictEqual(kept.title, "Kept");
        assert.strictEqual(asked.length, first);
      }),
    ),
  );

  it.effect.each<[string, Record<string, () => Response>]>([
    [
      "a missing page",
      { "https://www.example.com/a": () => html("<title>Page not found</title>", 404) },
    ],
    [
      "a page asking for proof of a human",
      { "https://www.example.com/a": () => html("<title>One moment…</title>", 202) },
    ],
    [
      "a sign-in page",
      {
        "https://www.example.com/a": () =>
          new Response(null, { status: 302, headers: { location: "/login?next=a" } }),
        "https://www.example.com/login?next=a": () => html("<title>Sign in</title>"),
      },
    ],
  ])("does not pass off %s as the link, but shows the site's icon", ([, site]) =>
    run({ ...site, "https://www.example.com/favicon.ico": png }, () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* get("https://www.example.com/a"), {
          title: null,
          byline: null,
          image: SMALL_ICON,
          complete: false,
        });
      }),
    ),
  );

  it.effect("prefers the site's icon to a banner of words, and asks again for a lost picture", () =>
    run(
      {
        "https://docs.example.com/a": () =>
          html(
            `<title>Install - Example</title><link rel="icon" href="/icon.png">
             <meta property="og:image" content="https://og.example.com/?title=Install">`,
          ),
        "https://docs.example.com/icon.png": png,
        "https://og.example.com/?title=Install": png,
        "https://www.example.com/b": () =>
          html(`<title>B</title><meta property="og:image" content="/gone.jpg">`),
        "https://www.example.com/favicon.ico": png,
      },
      () =>
        Effect.gen(function* () {
          assert.deepStrictEqual(yield* get("https://docs.example.com/a"), {
            title: "Install",
            byline: null,
            image: SMALL_ICON,
            complete: true,
          });
          const lost = yield* get("https://www.example.com/b");
          assert.deepStrictEqual([lost.image, lost.complete], [SMALL_ICON, false]);
        }),
    ),
  );

  it.effect.each([
    ["a tag that never closes", "<meta ".repeat(100_000)],
    ["a tag of one endless word", `<meta ${"a".repeat(500_000)}>`],
    ["a title that never closes", "<title ".repeat(100_000)],
  ])("is not held up by %s", ([, hostile]) =>
    run(
      {
        "https://www.example.com/a": () => html(`<meta name="og:title" content="Fine">${hostile}`),
      },
      () =>
        Effect.gen(function* () {
          assert.strictEqual((yield* get("https://www.example.com/a")).title, "Fine");
        }),
    ),
  );

  it.effect("refuses an icon file with more pictures inside than it looks through", () => {
    // 33 entries that all point at a picture small enough to pass.
    const ico = new Uint8Array(6 + 16 * 33 + PNG.length);
    const data = new DataView(ico.buffer);
    data.setUint16(2, 1, true);
    data.setUint16(4, 33, true);
    for (let entry = 0; entry < 33; entry += 1)
      data.setUint32(6 + 16 * entry + 12, 6 + 16 * 33, true);
    ico.set(PNG, 6 + 16 * 33);
    return run(
      {
        "https://www.example.com/a": () => html("<title>Trap</title>"),
        "https://www.example.com/favicon.ico": () => new Response(ico),
      },
      () =>
        Effect.gen(function* () {
          assert.strictEqual((yield* get("https://www.example.com/a")).image, null);
        }),
    );
  });

  it.effect("hands the image tools only files that are images", () =>
    run(
      {
        "https://www.example.com/a": () =>
          html(`<title>Trap</title><meta property="og:image" content="/playlist.png">`),
        "https://www.example.com/playlist.png": () =>
          new Response("#EXTM3U\nhttp://169.254.169.254/", {
            headers: { "content-type": "image/png" },
          }),
      },
      () =>
        Effect.gen(function* () {
          assert.strictEqual((yield* get("https://www.example.com/a")).image, null);
        }),
    ),
  );

  it.effect.each([
    "https://x.com/theo/status/2136193752117252340?s=46",
    "https://twitter.com/theo/status/2136193752117252340/photo/1",
    "https://t.co/abc",
  ])("shows a post's own words for %s", (url) =>
    run(
      {
        "https://t.co/abc": () =>
          new Response(null, {
            status: 301,
            headers: { location: "https://x.com/i/status/2136193752117252340" },
          }),
        "https://publish.x.com/oembed?omit_script=1&dnt=1&url=https%3A%2F%2Fx.com%2Fi%2Fstatus%2F2136193752117252340":
          () =>
            json({
              author_name: "Theo - t3.gg",
              html: `<blockquote><p lang="en">USE IT!!!<br><br>It&#39;s hard <a href="https://t.co/x">https://t.co/x</a></p>&mdash; Theo</blockquote>`,
            }),
        "https://api.fxtwitter.com/status/2136193752117252340": () =>
          json({ tweet: { author: { avatar_url: "https://pbs.twimg.com/a_normal.jpg" } } }),
        "https://pbs.twimg.com/a_200x200.jpg": png,
      },
      () =>
        Effect.gen(function* () {
          assert.deepStrictEqual(yield* get(url), {
            title: "USE IT!!! It's hard",
            byline: "Theo - t3.gg",
            image: SMALL_PHOTO,
            complete: true,
          });
        }),
    ),
  );

  it.effect("shows a pull request's own title and its owner's face", () =>
    run(
      {
        "https://github.com/acme/app/pull/12": () =>
          html(
            "<title>Fix it by ana · Pull Request #12 · acme/app · GitHub</title><meta property='og:title' content='Fix it by ana · Pull Request #12 · acme/app'>",
          ),
        "https://github.com/acme.png?size=192": png,
      },
      () =>
        Effect.gen(function* () {
          assert.deepStrictEqual(yield* get("https://github.com/acme/app/pull/12"), {
            title: "Fix it",
            byline: null,
            image: SMALL_PHOTO,
            complete: true,
          });
        }),
    ),
  );

  it.effect("contacts nothing for an address on the user's own network", () =>
    run({}, ({ asked }) =>
      Effect.gen(function* () {
        assert.strictEqual((yield* get("http://192.168.1.1/admin")).title, null);
        assert.deepStrictEqual(asked, []);
      }),
    ),
  );
});
