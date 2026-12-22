import { deriveBotActivity } from "@t3tools/client-runtime/state/bot-list";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useNavigate } from "@tanstack/react-router";
import { EllipsisIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { useChatThreadIds } from "../../state/chatChannels";
import { useQuietThreadShells } from "../../state/entities";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

/** The bot's avatar as a way to its settings and activity, wherever the bot heads a view. */
export function BotMenu(props: {
  readonly project: EnvironmentProject;
  readonly onNewConversation?: (() => void) | undefined;
  readonly className?: string;
  /** more: a toolbar's "…" instead of the bot itself. */
  readonly trigger?: "more";
  readonly children?: ReactNode;
}) {
  const { project } = props;
  const navigate = useNavigate();
  const threads = useQuietThreadShells();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const chatThreadIds = useChatThreadIds(project.environmentId);
  const activityCount = deriveBotActivity({ project, threads, chatThreadIds }).length;
  return (
    <Menu>
      <MenuTrigger
        render={
          props.trigger === "more" ? (
            <Button variant="ghost-muted" size="icon-sm" aria-label={`${project.title} menu`} />
          ) : (
            <button
              type="button"
              aria-label={`${project.title} menu`}
              className={cn(
                "shrink-0 cursor-pointer rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                props.className,
              )}
            />
          )
        }
      >
        {props.trigger === "more" ? <EllipsisIcon /> : props.children}
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuItem
          onClick={() =>
            void navigate({
              to: "/projects/$projectKey",
              params: { projectKey: deriveLogicalProjectKeyFromSettings(project, grouping) },
            })
          }
        >
          Bot settings
        </MenuItem>
        <MenuItem
          onClick={() =>
            void navigate({
              to: "/bots/$environmentId/$projectId/activity",
              params: { environmentId: project.environmentId, projectId: project.id },
            })
          }
        >
          {activityCount > 0 ? `Activity (${activityCount})` : "Activity"}
        </MenuItem>
        {props.onNewConversation ? (
          <MenuItem onClick={props.onNewConversation}>New conversation</MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
