import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { createFurPosterCache, type FurBakeSource, type FurPosters } from "./furPosterCache.ts";

const environmentId = EnvironmentId.make("laptop");
const poster = (key: string) => ({ small: `${key}-small`, large: `${key}-large` });
const bakes = (...keys: ReadonlyArray<string>) =>
  new Map(
    keys.map((key): [string, FurBakeSource] => [
      key,
      { environmentId, bake: { key, poster: poster(key), clips: {} } },
    ]),
  );
const saved = (...keys: ReadonlyArray<string>) => new Map(keys.map((key) => [key, poster(key)]));

function fixture(limit?: number) {
  let posters: FurPosters = new Map();
  const download = vi.fn(async (key: string, _source: FurBakeSource, _signal: AbortSignal) =>
    poster(key),
  );
  const remove = vi.fn(async (_key: string) => {});
  const cache = createFurPosterCache({
    download,
    remove,
    publish: (next) => (posters = next),
    ...(limit === undefined ? {} : { limit }),
  });
  return { cache, download, remove, keys: () => [...posters.keys()] };
}

it("downloads only the looks it lacks, and keeps those of environments that are away", async () => {
  const { cache, download, keys } = fixture();
  cache.hydrate(saved("v3-away", "v3-here"));
  await cache.sync(bakes("v3-here", "v3-new"));
  await cache.sync(new Map());
  expect(download.mock.calls.map(([key]) => key)).toEqual(["v3-new"]);
  expect(keys()).toEqual(["v3-away", "v3-here", "v3-new"]);
});

it("asks again for a look that failed, and saves bakes that change during a download", async () => {
  const { cache, download, keys } = fixture();
  download.mockRejectedValueOnce(new Error("offline"));
  await cache.sync(bakes("v3-a"));
  expect(keys()).toEqual([]);
  void cache.sync(bakes("v3-a"));
  await cache.sync(bakes("v3-a", "v3-b"));
  expect(keys()).toEqual(["v3-a", "v3-b"]);
});

it("gives up on a download that never settles, so other looks are still saved", async () => {
  vi.useFakeTimers();
  try {
    const { cache, download, keys } = fixture();
    download.mockImplementationOnce(
      (_key, _source, signal) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal))),
    );
    const synced = cache.sync(bakes("v3-stuck", "v3-fine"));
    await vi.runAllTimersAsync();
    await synced;
    expect(keys()).toEqual(["v3-fine"]);
  } finally {
    vi.useRealTimers();
  }
});

it("evicts the oldest looks no bake uses, and settles when more are live than fit", async () => {
  const { cache, download, remove, keys } = fixture(2);
  cache.hydrate(saved("v3-old", "v3-live"));
  await cache.sync(bakes("v3-live", "v3-new"));
  expect(keys()).toEqual(["v3-live", "v3-new"]);
  expect(remove.mock.calls).toEqual([["v3-old"]]);

  await cache.sync(bakes("v3-live", "v3-new", "v3-extra"));
  await cache.sync(bakes("v3-live", "v3-new", "v3-extra"));
  expect(download).toHaveBeenCalledOnce();
});

it("ignores a key that could not name a file safely", async () => {
  const { cache, download } = fixture();
  await cache.sync(bakes("../v3-a", "v3-a/b"));
  expect(download).not.toHaveBeenCalled();
});

it("saves the live looks again after a clear", async () => {
  const { cache, remove, keys } = fixture();
  cache.hydrate(saved("v3-away"));
  await cache.sync(bakes("v3-here"));
  await cache.clear();
  await cache.sync();
  expect(remove.mock.calls.flat().sort()).toEqual(["v3-away", "v3-here"]);
  expect(keys()).toEqual(["v3-here"]);
});
