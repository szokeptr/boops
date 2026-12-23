import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { videoDurationMs } from "./videoDuration.ts";

const box = (type: string, body: Uint8Array) => {
  const bytes = new Uint8Array(8 + body.length);
  new DataView(bytes.buffer).setUint32(0, bytes.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(body, 8);
  return bytes;
};
const join = (...parts: ReadonlyArray<Uint8Array>) =>
  new Uint8Array(parts.flatMap((part) => [...part]));

const movieHeader = (version: 0 | 1, timescale: number, duration: number) => {
  const body = new Uint8Array(108);
  const view = new DataView(body.buffer);
  view.setUint8(0, version);
  view.setUint32(version === 1 ? 20 : 12, timescale);
  if (version === 1) view.setBigUint64(24, BigInt(duration));
  else view.setUint32(16, duration);
  return box("mvhd", body);
};

it.effect.each([
  // Written after the media itself, as a camera does.
  [
    "version 0 at the end",
    join(
      box("ftyp", new Uint8Array(12)),
      box("mdat", new Uint8Array(5_000)),
      box("moov", movieHeader(0, 600, 40_200)),
    ),
    67_000,
  ],
  [
    "version 1",
    join(box("ftyp", new Uint8Array(12)), box("moov", movieHeader(1, 1_000, 3_500))),
    3_500,
  ],
  ["an unknown length", box("moov", movieHeader(0, 600, 0xffffffff)), null],
  ["another format", new TextEncoder().encode("not a video at all, just some text"), null],
  ["an empty file", new Uint8Array(), null],
] as const)("reads how long a video runs: %s", ([_name, bytes, expected]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "video-duration-" });
    const file = path.join(directory, "clip.mp4");
    yield* fileSystem.writeFile(file, bytes);
    assert.strictEqual(yield* videoDurationMs(file), expected);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
