import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";

import {
  parseSharedContentTab,
  SharedContentPage,
} from "../components/sharedContent/SharedContentPage";
import { SidebarInset } from "../components/ui/sidebar";
import { workspaceAreaProps } from "../lib/workspaceFocus";

function BotSharedRouteView() {
  const { environmentId, projectId } = Route.useParams();
  const { tab } = Route.useSearch();
  const contentArea = workspaceAreaProps("home", 1, "Shared content");
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <SharedContentPage
        key={`${environmentId}:${projectId}`}
        environmentId={environmentId as EnvironmentId}
        projectId={projectId as ProjectId}
        tab={parseSharedContentTab(tab)}
      />
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/bots/$environmentId/$projectId/shared")({
  component: BotSharedRouteView,
  validateSearch: (raw: Record<string, unknown>) => ({ tab: parseSharedContentTab(raw.tab) }),
});
