import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { createArtifactsEnvironmentAtoms } from "@t3tools/client-runtime/state/artifacts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type {
  Artifact,
  ArtifactId,
  ArtifactsDeleteInput,
  ArtifactsSaveRenderInput,
  EnvironmentId,
} from "@t3tools/contracts";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { connectionAtomRuntime } from "../connection/runtime";
import { useAtomCommand } from "./use-atom-command";
import { memberEnvironment } from "./members";
import { useEnvironmentQuery } from "./query";

const artifactsEnvironment = createArtifactsEnvironmentAtoms(connectionAtomRuntime);

const NO_ARTIFACTS: ReadonlyArray<Artifact> = [];
const NO_MEMBER_ATOM = Atom.make(null).pipe(Atom.withLabel("artifacts:no-environment-member"));

/** Artifacts are the owner's: a member session is denied them, so it never subscribes. */
export function useArtifactsAllowed(environmentId: EnvironmentId | null): boolean {
  const canChange = useAtomValue(artifactsEnvironment.saveRender.permissionAtom(environmentId));
  const member = useAtomValue(
    environmentId === null ? NO_MEMBER_ATOM : memberEnvironment.sessionMemberAtom(environmentId),
  );
  return environmentId !== null && canChange && member === null;
}

/** Every bot's artifacts on the environment, most recently changed first. */
export function useArtifacts(environmentId: EnvironmentId | null) {
  const allowed = useArtifactsAllowed(environmentId);
  const query = useEnvironmentQuery(
    allowed && environmentId !== null
      ? artifactsEnvironment.artifacts({ environmentId, input: {} })
      : null,
  );
  return {
    allowed,
    artifacts: query.data ?? NO_ARTIFACTS,
    loaded: query.data !== null,
    error: query.data === null ? query.error : null,
  };
}

export function useArtifact(environmentId: EnvironmentId | null, artifactId: ArtifactId | null) {
  const { artifacts, loaded, error } = useArtifacts(environmentId);
  return {
    artifact: artifacts.find((artifact) => artifact.id === artifactId) ?? null,
    loaded,
    error,
  };
}

function reportFailure(title: string, result: AtomCommandResult<unknown, unknown>) {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
  const error = squashAtomCommandFailure(result);
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: error instanceof Error ? error.message : "An error occurred.",
    }),
  );
}

/** Saving and deleting artifacts; each resolves null after toasting a failure. */
export function useArtifactCommands() {
  const runSave = useAtomCommand(artifactsEnvironment.saveRender, { reportFailure: false });
  const runRemove = useAtomCommand(artifactsEnvironment.remove, { reportFailure: false });
  const saveRender = async (environmentId: EnvironmentId, input: ArtifactsSaveRenderInput) => {
    const result = await runSave({ environmentId, input });
    reportFailure("Could not save the artifact", result);
    return result._tag === "Success" ? result.value : null;
  };
  const remove = async (environmentId: EnvironmentId, input: ArtifactsDeleteInput) => {
    const result = await runRemove({ environmentId, input });
    reportFailure("Could not delete the artifact", result);
    return result._tag === "Success";
  };
  return { saveRender, remove };
}
