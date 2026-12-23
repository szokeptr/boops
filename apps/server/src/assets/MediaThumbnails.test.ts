import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as MediaThumbnails from "./MediaThumbnails.ts";

const LARGE = "x".repeat(100_000);

/** Stands in for the system's image tools: `render` writes the file the command names last. */
const run = <A, E>(
  render: (output: string) => string | null,
  body: (context: {
    readonly directory: string;
    readonly commands: Ref.Ref<ReadonlyArray<string>>;
  }) => Effect.Effect<A, E, MediaThumbnails.MediaThumbnails | FileSystem.FileSystem | Path.Path>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "thumbnails-" });
    const commands = yield* Ref.make<ReadonlyArray<string>>([]);
    const layer = MediaThumbnails.layer.pipe(
      Layer.provide(
        Layer.mock(ProcessRunner.ProcessRunner)({
          run: ({ command, args }) =>
            Effect.gen(function* () {
              yield* Ref.update(commands, (seen) => [...seen, command]);
              const output = args.at(-1)!;
              const content = render(output);
              if (content !== null) yield* fileSystem.writeFileString(output, content);
              return {
                stdout: "",
                stderr: "",
                code: null,
                timedOut: false,
                stdoutTruncated: false,
                stderrTruncated: false,
                stdoutInvalidUtf8: false,
                stderrInvalidUtf8: false,
              };
            }).pipe(Effect.orDie),
        }),
      ),
      Layer.provide(ServerConfig.layerTest(process.cwd(), directory)),
      Layer.provide(Layer.succeed(HostProcess.Platform, "linux")),
    );
    return yield* body({ directory, commands }).pipe(Effect.provide(layer));
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

it.effect("makes a photo's thumbnail once, and again after the photo changes", () =>
  run(
    () => "still",
    ({ directory, commands }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { thumbnail } = yield* MediaThumbnails.MediaThumbnails;
        const photo = path.join(directory, "photo.png");
        yield* fileSystem.writeFileString(photo, LARGE);

        const first = yield* thumbnail(photo);
        assert.strictEqual(yield* fileSystem.readFileString(first!), "still");
        assert.strictEqual(yield* thumbnail(photo), first);
        assert.lengthOf(yield* Ref.get(commands), 1);

        yield* fileSystem.writeFileString(photo, `${LARGE}edited`);
        assert.notStrictEqual(yield* thumbnail(photo), first);
        assert.lengthOf(yield* Ref.get(commands), 2);
      }),
  ),
);

it.effect("serves small images as they are, and nothing where no tool can help", () =>
  run(
    () => null,
    ({ directory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { thumbnail } = yield* MediaThumbnails.MediaThumbnails;
        const icon = path.join(directory, "icon.png");
        const clip = path.join(directory, "clip.mp4");
        const notes = path.join(directory, "notes.txt");
        yield* fileSystem.writeFileString(icon, "small");
        yield* fileSystem.writeFileString(clip, LARGE);
        yield* fileSystem.writeFileString(notes, LARGE);
        assert.strictEqual(yield* thumbnail(icon), icon);
        assert.strictEqual(yield* thumbnail(clip), null);
        assert.strictEqual(yield* thumbnail(notes), null);
        assert.strictEqual(yield* thumbnail(path.join(directory, "missing.png")), null);
      }),
  ),
);
