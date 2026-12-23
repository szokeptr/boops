import { useAtomValue } from "@effect/atom-react";
import {
  createSharedContentEnvironmentAtoms,
  type SharedContentTarget,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentQuery } from "./query";

const sharedContentEnvironment = createSharedContentEnvironmentAtoms(connectionAtomRuntime);

/** How much was shared with a bot and the newest media; null until known. */
export function useSharedContentSummary(environmentId: EnvironmentId, projectId: ProjectId) {
  return useEnvironmentQuery(
    sharedContentEnvironment.summary({ environmentId, input: { projectId } }),
  ).data;
}

/** One kind of shared content, a page at a time. */
export function useSharedContent(target: SharedContentTarget) {
  const list = useAtomValue(sharedContentEnvironment.list(target));
  return {
    ...list,
    loadMore: () => sharedContentEnvironment.loadMore(appAtomRegistry, target),
    retry: () => sharedContentEnvironment.retry(appAtomRegistry, target),
  };
}
