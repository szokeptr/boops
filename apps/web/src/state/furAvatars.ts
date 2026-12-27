import { useAtomValue } from "@effect/atom-react";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { createFurAvatarsEnvironmentAtoms } from "@t3tools/client-runtime/state/fur-avatars";
import type { FurBakeSource, FurPoster } from "@t3tools/client-runtime/fur-poster-cache";
import {
  AuthOrchestrationReadScope,
  type EnvironmentId,
  type FurAvatarBake,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import {
  attachFurPosterUrl,
  furPosterCache,
  furPostersAtom,
  hydrateFurPosters,
} from "../assets/furPosterCache";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { assetEnvironment } from "./assets";
import { environmentPresentations } from "./presentation";
import { environmentSession, sessionHasScope } from "./session";

const furAvatarsEnvironment = createFurAvatarsEnvironmentAtoms(connectionAtomRuntime);

/** Bakes by key across environments; where two hold the same look, the further-baked one wins. */
export function indexFurBakes(
  environments: ReadonlyArray<readonly [EnvironmentId, ReadonlyArray<FurAvatarBake>]>,
): ReadonlyMap<string, FurBakeSource> {
  const index = new Map<string, FurBakeSource>();
  for (const [environmentId, bakes] of environments) {
    for (const bake of bakes) {
      const held = index.get(bake.key);
      if (held && Object.keys(held.bake.clips).length >= Object.keys(bake.clips).length) continue;
      index.set(bake.key, { environmentId, bake });
    }
  }
  return index;
}

const furBakesAtom = Atom.make((get) =>
  indexFurBakes(
    Array.from(get(environmentPresentations.presentationsAtom).keys()).flatMap((environmentId) => {
      if (
        !sessionHasScope(
          get(environmentSession.sessionStateAtom(environmentId)),
          AuthOrchestrationReadScope,
        )
      ) {
        return [];
      }
      const bakes = AsyncResult.getOrElse(
        get(furAvatarsEnvironment.bakes({ environmentId, input: {} })),
        () => null,
      );
      return bakes === null ? [] : [[environmentId, bakes] as const];
    }),
  ),
).pipe(Atom.withLabel("web-fur-avatar-bakes"));

/** The bake of a look on any connected environment; null while none has one. */
export function useFurBake(key: string | null): FurBakeSource | null {
  // Select the parts: the index rebuilds on every session revalidation, the bakes only on change.
  const bake = useAtomValue(furBakesAtom, (bakes) => (key && bakes.get(key)?.bake) || null);
  const environmentId = useAtomValue(
    furBakesAtom,
    (bakes) => (key && bakes.get(key)?.environmentId) || null,
  );
  return bake && environmentId ? { environmentId, bake } : null;
}

/** The look's poster saved in this browser, there with or without a connection. */
export function useFurPoster(key: string | null): FurPoster | null {
  return useAtomValue(furPostersAtom, (posters) => (key && posters.get(key)) || null);
}

/** Saves each look's poster in this browser as the server bakes it. */
export function startFurPosterCaching(): void {
  attachFurPosterUrl(async ({ environmentId, bake }, size, signal) => {
    const connectionAtom = environmentSession.preparedConnectionValueAtom(environmentId);
    if (Option.isNone(appAtomRegistry.get(connectionAtom))) return null;
    const resource = { _tag: "attachment", attachmentId: bake.poster[size] } as const;
    const atom = assetEnvironment.createUrl({ environmentId, input: { resource } });
    const result = await executeAtomQuery(appAtomRegistry, atom, {
      label: "fur poster url",
      reportFailure: false,
      signal,
    });
    const connection = appAtomRegistry.get(connectionAtom);
    return AsyncResult.isSuccess(result) && Option.isSome(connection)
      ? resolveAssetUrl(connection.value.httpBaseUrl, result.value.relativeUrl)
      : null;
  });
  // Downloading before the saved posters are read would fetch every one again.
  void hydrateFurPosters().then(() => {
    appAtomRegistry.subscribe(furBakesAtom, (bakes) => void furPosterCache.sync(bakes), {
      immediate: true,
    });
  });
}
