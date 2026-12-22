import { Outlet, createFileRoute } from "@tanstack/react-router";

import { SidebarInset } from "../components/ui/sidebar";
import { workspaceAreaProps } from "../lib/workspaceFocus";

function ArtifactsRouteLayout() {
  const contentArea = workspaceAreaProps("home", 1, "Artifacts");
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <Outlet />
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/artifacts")({
  component: ArtifactsRouteLayout,
});
