import { useAtomValue } from "@effect/atom-react";
import { createArtifactsEnvironmentAtoms } from "@t3tools/client-runtime/state/artifacts";
import type { Artifact, EnvironmentId } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { useEnvironmentQuery } from "./query";
import { useAtomCommand } from "./use-atom-command";

const artifactsEnvironment = createArtifactsEnvironmentAtoms(connectionAtomRuntime);

const NO_ARTIFACTS: ReadonlyArray<Artifact> = [];

/** Every bot's artifacts on the environment, newest change first, live from `artifacts.subscribe`. */
export function useArtifacts(environmentId: EnvironmentId | null) {
  const query = useEnvironmentQuery(
    environmentId === null ? null : artifactsEnvironment.artifacts({ environmentId, input: {} }),
  );
  return {
    artifacts: query.data ?? NO_ARTIFACTS,
    loaded: query.data !== null,
    error: query.data === null ? query.error : null,
  };
}

export function useSaveRenderAsArtifact(environmentId: EnvironmentId | null) {
  const allowed = useAtomValue(artifactsEnvironment.saveRender.permissionAtom(environmentId));
  const run = useAtomCommand(artifactsEnvironment.saveRender, "Could not save the artifact");
  return environmentId !== null && allowed ? run : null;
}

export function useDeleteArtifact(environmentId: EnvironmentId) {
  const allowed = useAtomValue(artifactsEnvironment.remove.permissionAtom(environmentId));
  const run = useAtomCommand(artifactsEnvironment.remove, "Could not delete the artifact");
  return allowed ? run : null;
}
