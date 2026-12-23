import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

interface Box {
  readonly type: string;
  readonly bodyStart: number;
  readonly end: number;
}

const HEADER_BYTES = 16;
/** Enough of `mvhd` for its timescale and duration in either version. */
const MOVIE_HEADER_BYTES = 32;
/** Boxes to look at on one level; a real file has a handful. */
const MAX_BOXES = 64;

/** How long an MP4 or QuickTime video runs, from its movie header; null when it does not say. */
export const videoDurationMs = Effect.fn("videoDurationMs")(
  function* (filePath: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const file = yield* fileSystem.open(filePath, { flag: "r" });
    const size = Number((yield* file.stat).size);

    const read = Effect.fnUntraced(function* (offset: number, length: number) {
      const buffer = new Uint8Array(length);
      yield* file.seek(BigInt(offset), "start");
      const bytes = yield* file.read(buffer);
      return new DataView(buffer.buffer, 0, bytes);
    });
    const find = Effect.fnUntraced(function* (type: string, start: number, end: number) {
      let offset = start;
      for (let count = 0; count < MAX_BOXES && offset + 8 <= end; count += 1) {
        const header = yield* read(offset, HEADER_BYTES);
        if (header.byteLength < 8) return null;
        const small = header.getUint32(0);
        const large = small === 1 && header.byteLength >= HEADER_BYTES;
        const length = large ? Number(header.getBigUint64(8)) : small === 0 ? end - offset : small;
        if (length < 8) return null;
        const box: Box = {
          type: String.fromCharCode(...[4, 5, 6, 7].map((at) => header.getUint8(at))),
          bodyStart: offset + (large ? 16 : 8),
          end: Math.min(end, offset + length),
        };
        if (box.type === type) return box;
        offset += length;
      }
      return null;
    });

    const movie = yield* find("moov", 0, size);
    const header = movie === null ? null : yield* find("mvhd", movie.bodyStart, movie.end);
    if (header === null) return null;
    const view = yield* read(header.bodyStart, MOVIE_HEADER_BYTES);
    if (view.byteLength < MOVIE_HEADER_BYTES) return null;
    const long = view.getUint8(0) === 1;
    const timescale = view.getUint32(long ? 20 : 12);
    const duration = long ? Number(view.getBigUint64(24)) : view.getUint32(16);
    // All ones marks a duration the writer did not know.
    if (timescale === 0 || duration === 0 || (!long && duration === 0xffffffff)) return null;
    const milliseconds = Math.round((duration / timescale) * 1_000);
    return Number.isSafeInteger(milliseconds) ? milliseconds : null;
  },
  Effect.scoped,
  // A file it cannot read or parse is shown without a length.
  Effect.catchCause(() => Effect.succeed(null)),
);
