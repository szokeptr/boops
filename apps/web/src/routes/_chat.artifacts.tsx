import { Outlet, createFileRoute } from "@tanstack/react-router";

import { AppRouteModal } from "../components/AppRouteModal";

function ArtifactsRouteLayout() {
  return (
    <AppRouteModal label="Artifacts">
      <Outlet />
    </AppRouteModal>
  );
}

export const Route = createFileRoute("/_chat/artifacts")({
  component: ArtifactsRouteLayout,
});
