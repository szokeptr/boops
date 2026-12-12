import type { ArtifactId, EnvironmentId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { ArtifactDetailPage } from "../components/artifacts/ArtifactsPage";

function ArtifactDetailRouteView() {
  const { environmentId, artifactId } = Route.useParams();
  return (
    <ArtifactDetailPage
      key={`${environmentId}:${artifactId}`}
      environmentId={environmentId as EnvironmentId}
      artifactId={artifactId as ArtifactId}
    />
  );
}

export const Route = createFileRoute("/_chat/artifacts/$environmentId/$artifactId")({
  component: ArtifactDetailRouteView,
});
