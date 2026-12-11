import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** Every bot's artifacts on an environment, and the ways a person changes them. */
export function createArtifactsEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** Read as `artifacts({ environmentId, input: {} })`, newest change first. */
    artifacts: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:artifacts",
      tag: WS_METHODS.artifactsSubscribe,
    }),
    saveRender: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:artifacts:save-render",
      tag: WS_METHODS.artifactsSaveRender,
    }),
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:artifacts:delete",
      tag: WS_METHODS.artifactsDelete,
    }),
  };
}
