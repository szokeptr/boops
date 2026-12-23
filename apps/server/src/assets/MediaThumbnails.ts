import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Data from "effect/Data";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { mediaKindFromPath } from "@t3tools/shared/mediaPreview";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";

/** Covers a third of a phone's width at 3x, and a desktop tile at 2x. */
const THUMBNAIL_PIXELS = 480;
/** Already as light as a thumbnail would be. */
const SMALL_IMAGE_BYTES = 48 * 1024;
const RENDER_TIMEOUT = "20 seconds";
const RENDERS_AT_ONCE = 3;
const REMEMBERED = 2_048;

/** The file to serve for a small still: a cached JPEG, or an image already small enough. */
export class MediaThumbnails extends Context.Service<
  MediaThumbnails,
  {
    /** Null when this machine cannot make one; an image can then be shown in full. */
    readonly thumbnail: (filePath: string) => Effect.Effect<string | null>;
  }
>()("boops/assets/MediaThumbnails") {}

/** An edited file is another original, so it gets a new thumbnail. */
class Original extends Data.Class<{
  readonly path: string;
  readonly modified: number;
  readonly size: number;
  readonly kind: "image" | "video";
}> {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const runner = yield* ProcessRunner.ProcessRunner;
  const platform = yield* HostProcess.Platform;
  const digest = yield* Digest.Digest;
  const random = yield* SecureRandom.SecureRandom;
  const renderSlots = yield* Semaphore.make(RENDERS_AT_ONCE);
  const directory = path.join(config.providerStatusCacheDir, "media-thumbnails");

  const run = (command: string, args: ReadonlyArray<string>) =>
    runner.run({ command, args, timeout: RENDER_TIMEOUT, outputMode: "truncate" });

  const shrink = (from: string, to: string) => {
    const format = ["-s", "format", "jpeg", "-s", "formatOptions", "72"];
    return run("/usr/bin/sips", [...format, "-Z", String(THUMBNAIL_PIXELS), from, "--out", to]);
  };

  const firstFrame = (from: string, to: string, kind: "image" | "video") => {
    const seek = kind === "video" ? ["-ss", "0.1"] : [];
    const fit = `scale=${THUMBNAIL_PIXELS}:${THUMBNAIL_PIXELS}:force_original_aspect_ratio=decrease`;
    const still = ["-frames:v", "1", "-vf", fit, "-q:v", "4", to];
    return run("ffmpeg", ["-v", "error", ...seek, "-i", from, ...still]);
  };

  const isFile = (filePath: string) =>
    fileSystem.stat(filePath).pipe(
      Effect.map((info) => info.type === "File" && Number(info.size) > 0),
      Effect.orElseSucceed(() => false),
    );

  const render = Effect.fn("MediaThumbnails.render")(function* (
    from: string,
    kind: "image" | "video",
    scratch: string,
  ) {
    const to = path.join(scratch, "thumbnail.jpg");
    if (platform !== "darwin") {
      yield* firstFrame(from, to, kind);
    } else if (kind === "image") {
      yield* shrink(from, to);
    } else {
      yield* run("/usr/bin/qlmanage", ["-t", "-s", String(THUMBNAIL_PIXELS), "-o", scratch, from]);
      const poster = path.join(scratch, `${path.basename(from)}.png`);
      // Quick Look cannot run where the server itself is sandboxed.
      if (yield* isFile(poster)) yield* shrink(poster, to);
      else yield* firstFrame(from, to, kind);
    }
    return to;
  });

  const rendered = yield* Cache.makeWith(
    Effect.fnUntraced(function* (original: Original) {
      const { path: filePath, kind } = original;
      const revision = [filePath, original.modified, original.size].join("\0");
      const name = yield* digest
        .digest(Digest.sha256, new TextEncoder().encode(revision))
        .pipe(Effect.map(Hex.encode));
      const cached = path.join(directory, `${name}.jpg`);
      if (yield* isFile(cached)) return cached;
      yield* renderSlots.withPermit(
        Effect.gen(function* () {
          yield* fileSystem.makeDirectory(directory, { recursive: true });
          const scratch = path.join(directory, `.${yield* random.uuidV4()}`);
          yield* Effect.acquireUseRelease(
            fileSystem.makeDirectory(scratch),
            () =>
              render(filePath, kind, scratch).pipe(
                Effect.flatMap((made) => fileSystem.rename(made, cached)),
              ),
            () => fileSystem.remove(scratch, { recursive: true }).pipe(Effect.ignore),
          );
        }),
      );
      return cached;
    }),
    {
      capacity: REMEMBERED,
      timeToLive: Exit.match({
        onSuccess: () => Duration.infinity,
        // Long enough that a grid of files this machine cannot read does not retry each one.
        onFailure: () => Duration.minutes(5),
      }),
    },
  );

  const thumbnail = Effect.fn("MediaThumbnails.thumbnail")(
    function* (filePath: string) {
      const kind = mediaKindFromPath(filePath);
      if (kind !== "image" && kind !== "video") return null;
      if (/\.svg$/i.test(filePath)) return null;
      const info = yield* fileSystem.stat(filePath);
      const size = Number(info.size);
      if (kind === "image" && size <= SMALL_IMAGE_BYTES) return filePath;
      const modified = Option.match(info.mtime, { onNone: () => 0, onSome: (at) => at.getTime() });
      const key = new Original({ path: filePath, modified, size, kind });
      const cached = yield* Cache.get(rendered, key);
      if (yield* isFile(cached)) return cached;
      yield* Cache.invalidate(rendered, key);
      return yield* Cache.get(rendered, key);
    },
    Effect.tapError((cause) => Effect.logDebug("Could not make a media thumbnail.", { cause })),
    Effect.orElseSucceed(() => null),
  );

  return MediaThumbnails.of({ thumbnail });
});

export const layer = Layer.effect(MediaThumbnails, make);
