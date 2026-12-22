import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { cn } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import { useArtifacts } from "../../state/artifacts";
import { compareArtifacts } from "../artifacts/artifactThumbnails";
import { ArtifactTile } from "../artifacts/ArtifactTile";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const SHELF_SIZE = 2;

/** The pages this bot made, a click away from the conversation that made them. */
export function ThreadArtifactsPanel(props: {
  readonly project: EnvironmentProject;
  readonly threadRef: ScopedThreadRef;
}) {
  const { project, threadRef } = props;
  const { artifacts } = useArtifacts(project.environmentId);
  const own = artifacts
    .filter((artifact) => artifact.projectId === project.id)
    .toSorted(compareArtifacts);
  if (own.length === 0) return null;
  return (
    <ThreadDetailsSection
      headingId="thread-details-artifacts-heading"
      title="Artifacts"
      data-thread-artifacts-panel
      actions={
        own.length > SHELF_SIZE ? (
          <ThreadDetailsControl
            size="xs"
            variant="ghost"
            part="meta"
            onClick={() => useRightPanelStore.getState().open(threadRef, "artifacts")}
          >
            All {own.length}
          </ThreadDetailsControl>
        ) : null
      }
    >
      <ul
        className={cn("m-0 grid list-none gap-3 p-0 px-2.5 pb-1", own.length > 1 && "grid-cols-2")}
      >
        {own.slice(0, SHELF_SIZE).map((artifact) => (
          <li key={artifact.id} className="min-w-0">
            <ArtifactTile
              environmentId={project.environmentId}
              artifact={artifact}
              wide={own.length === 1}
              onOpen={() => useRightPanelStore.getState().openArtifact(threadRef, artifact.id)}
            />
          </li>
        ))}
      </ul>
    </ThreadDetailsSection>
  );
}
