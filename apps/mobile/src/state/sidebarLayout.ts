import { useAtomValue } from "@effect/atom-react";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  chooseSidebarLayoutHome,
  createSidebarLayoutEnvironmentAtoms,
} from "@t3tools/client-runtime/state/sidebar-sections";
import { EMPTY_SIDEBAR_LAYOUT, type EnvironmentId, SidebarLayout } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect } from "react";

import { environmentCatalog } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import * as Runtime from "../lib/runtime";
import * as MobileDatabase from "../persistence/mobile-database";
import { appAtomRegistry } from "./atom-registry";
import { useEnvironments } from "./environments";
import { useAtomCommand } from "./use-atom-command";

const sidebarLayoutEnvironment = createSidebarLayoutEnvironmentAtoms(connectionAtomRuntime);

const CACHE_SCHEMA_VERSION = 1;
const StoredSidebarLayout = Schema.fromJsonString(
  Schema.Struct({ environmentId: Schema.String, layout: SidebarLayout }),
);
const decodeStoredSidebarLayout = Schema.decodeUnknownEffect(StoredSidebarLayout);
const encodeStoredSidebarLayout = Schema.encodeEffect(StoredSidebarLayout);

const cacheRuntime = Atom.runtime(Runtime.layer);

/** The layout this device last saw an environment keep, so sections paint before it answers. */
const cachedLayoutAtom = Atom.family((environmentId: EnvironmentId) =>
  cacheRuntime
    .atom(
      MobileDatabase.MobileDatabase.pipe(
        Effect.flatMap((database) => database.loadCache(environmentId, "sidebar-layout", "layout")),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed(null),
            onSome: (raw) =>
              decodeStoredSidebarLayout(raw).pipe(
                Effect.map((stored) =>
                  stored.environmentId === environmentId ? stored.layout : null,
                ),
              ),
          }),
        ),
        Effect.orElseSucceed(() => null),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withLabel(`mobile:sidebar-layout:cached:${environmentId}`)),
);

const cachedHomeAtom = Atom.family((environmentIds: string) =>
  Atom.make((get) =>
    chooseSidebarLayoutHome(
      environmentIds
        .split("\n")
        .filter((id) => id.length > 0)
        .map((id) => {
          const environmentId = id as EnvironmentId;
          const result = get(cachedLayoutAtom(environmentId));
          return { environmentId, layout: AsyncResult.getOrElse(result, () => null) };
        }),
    ),
  ),
);

/** True once every enabled environment's cached layout is read, so the splash can wait for it. */
export const sidebarLayoutCachesReadAtom = Atom.make((get) => {
  const catalog = get(environmentCatalog.catalogValueAtom);
  if (!catalog.isReady) return false;
  let allRead = true;
  for (const environmentId of enabledEnvironmentIds(catalog)) {
    if (AsyncResult.isInitial(get(cachedLayoutAtom(environmentId)))) allRead = false;
  }
  return allRead;
}).pipe(Atom.withLabel("mobile:sidebar-layout:caches-read"));

let lastSaved: SidebarLayout | null = null;

function saveCachedLayout(environmentId: EnvironmentId, layout: SidebarLayout) {
  if (lastSaved === layout) return;
  lastSaved = layout;
  void Runtime.runtime.runPromise(
    encodeStoredSidebarLayout({ environmentId, layout }).pipe(
      Effect.flatMap((payload) =>
        MobileDatabase.MobileDatabase.pipe(
          Effect.flatMap((database) =>
            database.saveCache(
              environmentId,
              "sidebar-layout",
              "layout",
              CACHE_SCHEMA_VERSION,
              payload,
            ),
          ),
        ),
      ),
      Effect.catch((cause) => Effect.logWarning("Could not cache the sidebar layout.", cause)),
    ),
  );
}

/** The viewer's sidebar sections, and a way to change them on every client they use. */
export function useSidebarLayout() {
  const { environments } = useEnvironments();
  const environmentIds = environments.map((environment) => environment.environmentId).join("\n");
  const home = useAtomValue(sidebarLayoutEnvironment.home(environmentIds));
  const cachedHome = useAtomValue(cachedHomeAtom(environmentIds));
  const pending = useAtomValue(sidebarLayoutEnvironment.pending);
  const server = home?.layout ?? null;
  const layout =
    pending !== null && pending.base === server
      ? pending.layout
      : (server ?? cachedHome?.layout ?? EMPTY_SIDEBAR_LAYOUT);
  const runSet = useAtomCommand(sidebarLayoutEnvironment.set, "Could not save the sidebar");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes the server's layout to the device cache for the next launch
  useEffect(() => {
    if (home !== null && server !== null) saveCachedLayout(home.environmentId, server);
  }, [home, server]);
  const update = (change: (layout: SidebarLayout) => SidebarLayout) => {
    if (home === null || server === null) return;
    const next = change(layout);
    appAtomRegistry.set(sidebarLayoutEnvironment.pending, { layout: next, base: server });
    void runSet({ environmentId: home.environmentId, input: { layout: next } }).then((result) => {
      if (result._tag === "Failure") appAtomRegistry.set(sidebarLayoutEnvironment.pending, null);
    });
  };
  return { layout, loaded: server !== null, update };
}
