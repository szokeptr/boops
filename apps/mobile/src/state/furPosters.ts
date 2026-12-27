import {
  createFurPosterCache,
  type FurPoster,
  type FurPosters,
  isFurPosterKey,
} from "@t3tools/client-runtime/fur-poster-cache";
import { type AssetResource, FUR_SIZES } from "@t3tools/contracts";
import { Directory, File, Paths } from "expo-file-system";

import { refreshAssetUrl } from "./assets";
import { appAtomRegistry } from "./atom-registry";
import { furBakesAtom, furPostersAtom } from "./furAvatars";

// A folder per look, holding the server's two sizes or the one PNG this phone drew. Kept with the
// documents because iOS empties the caches folder when space runs low.
const root = () => new Directory(Paths.document, "fur-posters");
const DRAWN_FILE = "drawn.png";

function posterIn(folder: Directory): FurPoster {
  const drawn = new File(folder, DRAWN_FILE);
  if (drawn.exists) return { small: drawn.uri, large: drawn.uri };
  return {
    small: new File(folder, "small.webp").uri,
    large: new File(folder, "large.webp").uri,
  };
}

/** Fills a look's folder aside, then moves it into place, so a listed poster is always whole. */
async function save(key: string, fill: (staging: Directory) => Promise<void>): Promise<FurPoster> {
  const staging = new Directory(root(), `${key}.tmp`);
  if (staging.exists) staging.delete();
  staging.create({ intermediates: true });
  await fill(staging);
  const folder = new Directory(root(), key);
  if (folder.exists) folder.delete();
  staging.moveSync(folder);
  return posterIn(new Directory(root(), key));
}

const cache = createFurPosterCache({
  download: async (key, { environmentId, bake }, signal) => {
    const urls = await Promise.all(
      FUR_SIZES.map((size) => {
        const resource: AssetResource = {
          _tag: "attachment",
          attachmentId: bake.poster[size],
          mimeType: "image/webp",
        };
        return refreshAssetUrl(environmentId, resource, signal);
      }),
    );
    return save(key, async (staging) => {
      for (const [index, size] of FUR_SIZES.entries()) {
        const url = urls[index];
        if (!url) throw new Error("The poster is unavailable while its environment is away.");
        await File.downloadFileAsync(url, new File(staging, `${size}.webp`), { signal });
      }
    });
  },
  remove: async (key) => {
    const folder = new Directory(root(), key);
    if (folder.exists) folder.delete();
  },
  publish: (posters) => appAtomRegistry.set(furPostersAtom, posters),
});

function savedPosters(): FurPosters {
  if (!root().exists) return new Map();
  const folders: Array<{ folder: Directory; savedAt: number }> = [];
  for (const entry of root().list()) {
    if (entry instanceof Directory && isFurPosterKey(entry.name)) {
      folders.push({ folder: entry, savedAt: entry.info().modificationTime ?? 0 });
    } else {
      // A download the app was closed during.
      entry.delete();
    }
  }
  folders.sort((left, right) => left.savedAt - right.savedAt);
  return new Map(folders.map(({ folder }) => [folder.name, posterIn(folder)]));
}

/** Lists the saved posters before anything renders, then saves each look the server bakes. */
export function installFurPosters(): () => void {
  try {
    cache.hydrate(savedPosters());
  } catch (error) {
    if (__DEV__) console.warn("[fur-posters] could not list the saved posters", error);
  }
  return appAtomRegistry.subscribe(furBakesAtom, (bakes) => void cache.sync(bakes), {
    immediate: true,
  });
}

/** Keeps the phone's own drawing of a just saved look; the server bakes the same picture later. */
export function rememberFurStill(key: string, uri: string) {
  cache.put(key, { small: uri, large: uri });
  const [, base64] = uri.split(";base64,");
  if (!base64) return;
  void save(key, async (staging) => {
    await new File(staging, DRAWN_FILE).write(base64, { encoding: "base64" });
  }).then(
    (poster) => cache.put(key, poster),
    (error: unknown) => {
      if (__DEV__) console.warn("[fur-posters] could not save a drawn poster", error);
    },
  );
}

export const clearFurPosters = () => cache.clear();
