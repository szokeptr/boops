import type { EnvironmentId, FurAvatarBake, FurSize } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

/** Looks kept per device; one takes about 30 KB. */
const FUR_POSTER_LIMIT = 256;
/** A URL asked for as its environment drops never comes; the other looks go on without it. */
const DOWNLOAD_TIMEOUT = "30 seconds";

/** Where a look's poster can be drawn from without a connection, at each baked size. */
export type FurPoster = Readonly<Record<FurSize, string>>;
export type FurPosters = ReadonlyMap<string, FurPoster>;

export interface FurBakeSource {
  readonly environmentId: EnvironmentId;
  readonly bake: FurAvatarBake;
}

/** Storage names posters by these keys, and they come from the server. */
export const isFurPosterKey = (key: string) => /^v\d+-[a-z0-9]+$/.test(key);

/**
 * Keeps every look's poster on the device, so bots wear their fur before and without a
 * connection. A key names one drawing for good, so an entry is never refreshed, only evicted.
 */
export function createFurPosterCache(input: {
  readonly download: (
    key: string,
    source: FurBakeSource,
    signal: AbortSignal,
  ) => Promise<FurPoster>;
  readonly remove: (key: string) => Promise<void>;
  readonly publish: (posters: FurPosters) => void;
  readonly limit?: number;
}) {
  const limit = input.limit ?? FUR_POSTER_LIMIT;
  // Oldest first.
  let posters: FurPosters = new Map();
  let bakes: ReadonlyMap<string, FurBakeSource> = new Map();
  let running: Promise<void> | null = null;
  let rerun = false;

  const publish = (next: FurPosters) => {
    posters = next;
    input.publish(next);
  };

  const wantedKeys = () => [...bakes.keys()].filter(isFurPosterKey).slice(0, limit);

  const evict = async () => {
    if (posters.size <= limit) return;
    const wanted = new Set(wantedKeys());
    const spare = [...posters.keys()].filter((key) => !wanted.has(key));
    const evicted = spare.slice(0, posters.size - limit);
    const next = new Map(posters);
    for (const key of evicted) next.delete(key);
    publish(next);
    await Promise.all(evicted.map((key) => input.remove(key).catch(() => {})));
  };

  const download = (key: string, source: FurBakeSource) =>
    Effect.runPromise(
      Effect.tryPromise((signal) => input.download(key, source, signal)).pipe(
        Effect.timeout(DOWNLOAD_TIMEOUT),
        Effect.orElseSucceed(() => null),
      ),
    );

  const pass = async () => {
    for (const key of wantedKeys()) {
      if (rerun) return;
      const source = bakes.get(key);
      if (source === undefined || posters.has(key)) continue;
      // A look that fails is asked for again when the bakes next change, as on a reconnect.
      const poster = await download(key, source);
      if (poster !== null && !posters.has(key)) publish(new Map(posters).set(key, poster));
    }
    await evict();
  };

  const run = async () => {
    do {
      rerun = false;
      await pass();
    } while (rerun);
  };

  const sync = (next: ReadonlyMap<string, FurBakeSource> = bakes): Promise<void> => {
    bakes = next;
    if (running !== null) rerun = true;
    return (running ??= run().finally(() => {
      running = null;
    }));
  };

  return {
    /** The posters an earlier run saved, oldest first. */
    hydrate: (saved: FurPosters) => publish(new Map([...saved, ...posters])),
    /** Downloads the posters of these bakes that the device lacks. */
    sync,
    /** Adds a poster drawn on this device. */
    put: (key: string, poster: FurPoster) => {
      if (isFurPosterKey(key)) publish(new Map(posters).set(key, poster));
    },
    /** Deletes every poster, then saves the current bakes' again. */
    clear: async () => {
      const keys = [...posters.keys()];
      // Dropped only once deleted, so a running download cannot restore a file about to go.
      await Promise.all(keys.map((key) => input.remove(key).catch(() => {})));
      const next = new Map(posters);
      for (const key of keys) next.delete(key);
      publish(next);
      void sync();
    },
  };
}
