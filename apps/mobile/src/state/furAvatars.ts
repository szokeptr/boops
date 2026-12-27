import { useAtomValue } from "@effect/atom-react";
import { createFurAvatarsEnvironmentAtoms } from "@t3tools/client-runtime/state/fur-avatars";
import type {
  FurBakeSource,
  FurPoster,
  FurPosters,
} from "@t3tools/client-runtime/fur-poster-cache";
import type { FurAvatarBake } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentPresentations } from "./presentation";

const furAvatarsEnvironment = createFurAvatarsEnvironmentAtoms(connectionAtomRuntime);

const clipCount = (bake: FurAvatarBake) => Object.keys(bake.clips).length;

/** Every connected environment's bakes by look key; equal looks share one, the most complete wins. */
export const furBakesAtom = Atom.make((get) => {
  const bakes = new Map<string, FurBakeSource>();
  for (const environmentId of get(environmentPresentations.presentationsAtom).keys()) {
    const result = get(furAvatarsEnvironment.bakes({ environmentId, input: {} }));
    for (const bake of AsyncResult.getOrElse(result, () => null) ?? []) {
      const known = bakes.get(bake.key);
      if (known === undefined || clipCount(bake) > clipCount(known.bake)) {
        bakes.set(bake.key, { environmentId, bake });
      }
    }
  }
  return bakes;
}).pipe(Atom.withLabel("mobile-fur-avatars:all"));

const furBakeAtom = Atom.family((key: string) =>
  Atom.make((get) => get(furBakesAtom).get(key) ?? null).pipe(
    Atom.withLabel("mobile-fur-avatars:bake"),
  ),
);

export function useFurBake(key: string): FurBakeSource | null {
  return useAtomValue(furBakeAtom(key));
}

/** The posters saved on this phone by look key; `furPosters.ts` fills it before the first render. */
export const furPostersAtom = Atom.make<FurPosters>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-fur-avatars:posters"),
);

export function useFurPoster(key: string): FurPoster | null {
  return useAtomValue(furPostersAtom, (posters) => posters.get(key) ?? null);
}
