import { LinkPreview, WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { request } from "../rpc/client.ts";
import { persistQuery } from "./queryPersistence.ts";
import { createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

const STALE_TIME_MS = 10 * 60_000;
const IDLE_TTL_MS = 30 * 60_000;

/** What the environment's server read from the pages linked in its conversations. */
export function createLinkPreviewEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    preview: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:link-preview",
      tag: WS_METHODS.linkPreviewsGet,
      persistence: persistQuery(LinkPreview),
      staleTimeMs: STALE_TIME_MS,
      idleTtlMs: IDLE_TTL_MS,
      // A sent message keeps the preview it had; only a link that showed nothing is asked again.
      execute: (input, _emit, previous) =>
        Option.isSome(previous) && previous.value.title !== null
          ? Effect.succeed(previous.value)
          : request(WS_METHODS.linkPreviewsGet, input),
    }),
  };
}
