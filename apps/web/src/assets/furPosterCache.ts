import {
  createFurPosterCache,
  type FurBakeSource,
  type FurPoster,
  type FurPosters,
} from "@t3tools/client-runtime/fur-poster-cache";
import { FUR_SIZES, type FurSize } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "~/rpc/atomRegistry";

const DATABASE_NAME = "t3code:fur-posters";
const STORE_NAME = "posters";

type FurPosterImages = Readonly<Record<FurSize, Blob>>;
interface StoredPoster {
  readonly key: string;
  readonly savedAt: number;
  readonly images: FurPosterImages;
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  }));
}

async function withStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const transaction = (await openDatabase()).transaction(STORE_NAME, mode);
  const request = use(transaction.objectStore(STORE_NAME));
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(request.result));
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
}

/** The posters saved in this browser by look key, as object URLs. */
export const furPostersAtom = Atom.make<FurPosters>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel("web-fur-avatars:posters"),
);

const objectUrls = (images: FurPosterImages): FurPoster => ({
  small: URL.createObjectURL(images.small),
  large: URL.createObjectURL(images.large),
});

type PosterUrl = (
  source: FurBakeSource,
  size: FurSize,
  signal: AbortSignal,
) => Promise<string | null>;
let posterUrl: PosterUrl = () => Promise.resolve(null);

/** Minting a URL needs the connection runtime, whose storage hydrates this cache. */
export function attachFurPosterUrl(mint: PosterUrl) {
  posterUrl = mint;
}

async function fetchImage(
  source: FurBakeSource,
  size: FurSize,
  signal: AbortSignal,
): Promise<Blob> {
  const url = await posterUrl(source, size, signal);
  if (url === null) throw new Error("The poster is unavailable while its environment is away.");
  const response = await fetch(url, { signal });
  const image = await response.blob();
  if (!response.ok || !image.type.startsWith("image/")) {
    throw new Error(`Poster request failed with ${response.status}.`);
  }
  return image;
}

export const furPosterCache = createFurPosterCache({
  download: async (key, source, signal) => {
    const [small, large] = await Promise.all(
      FUR_SIZES.map((size) => fetchImage(source, size, signal)),
    );
    const images = { small: small!, large: large! };
    const record: StoredPoster = { key, savedAt: Date.now(), images };
    // Without room to save it, the poster still serves until the page closes.
    await withStore("readwrite", (store) => store.put(record)).catch(() => {});
    return objectUrls(images);
  },
  remove: async (key) => {
    await withStore("readwrite", (store) => store.delete(key));
  },
  publish: (posters) => appAtomRegistry.set(furPostersAtom, posters),
});

let hydration: Promise<void> | undefined;

/** Reads the saved posters once. Never rejects: without storage, bots wait for a connection. */
export const hydrateFurPosters = () =>
  (hydration ??= withStore<Array<StoredPoster>>("readonly", (store) => store.getAll())
    .then((records) => {
      const oldestFirst = records.sort((left, right) => left.savedAt - right.savedAt);
      furPosterCache.hydrate(
        new Map(oldestFirst.map((record) => [record.key, objectUrls(record.images)])),
      );
    })
    .catch(() => {}));
