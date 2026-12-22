import { isBotConversationThread } from "@t3tools/client-runtime/state/bot-list";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { HistoryIcon, PhoneIcon, Settings2Icon, type LucideIcon } from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { BotAvatar } from "../bots/BotAvatar";
import { useBotCallAction } from "../bots/BotCallButton";
import { botRowAvatarStatus, BotStatusLine } from "../bots/BotStatusLine";
import { useBotRow } from "../bots/useBotRow";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

/** Who this conversation is with, what it is doing, and the things you do with a bot. */
export function ThreadBotIdentity(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const thread = useQuietThreadShell({
    environmentId: props.environmentId,
    threadId: props.threadId,
  });
  const project = useProject(
    thread ? { environmentId: thread.environmentId, projectId: thread.projectId } : null,
  );
  const row = useBotRow(project);
  if (!thread || !project || !row) return null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-identity-heading"
      title={row.name}
      showHeading={false}
    >
      <div data-bot-greets="" className="flex min-w-0 flex-col items-center px-2 pt-2 text-center">
        <BotAvatar avatar={row.avatar} name={row.name} size={88} {...botRowAvatarStatus(row)} />
        <h2 className="mt-1 w-full truncate font-bold text-lg tracking-tight">{row.name}</h2>
        <p className="w-full truncate text-muted-foreground text-xs">
          <BotStatusLine row={row} />
        </p>
        <div className="mt-3.5 flex w-full gap-1.5">
          {/* Calls join a conversation; helper and Heartbeat threads have none to join. */}
          {isBotConversationThread(thread, row.mainThreadId) ? (
            <CallAction bot={project} threadId={props.threadId} />
          ) : null}
          <ActivityAction project={project} count={row.activityThreadCount} />
          <SettingsAction project={project} />
        </div>
      </div>
    </ThreadDetailsSection>
  );
}

function CallAction(props: { readonly bot: EnvironmentProject; readonly threadId: ThreadId }) {
  const action = useBotCallAction(props.bot, props.threadId);
  if (action === null) return null;
  return (
    <HeroAction
      icon={PhoneIcon}
      label={action.inThisCall ? "On call" : "Call"}
      description={action.label}
      onClick={action.run}
    />
  );
}

function ActivityAction(props: { readonly project: EnvironmentProject; readonly count: number }) {
  const { project, count } = props;
  const navigate = useNavigate();
  return (
    <HeroAction
      icon={HistoryIcon}
      label="Activity"
      description={count > 0 ? `Activity (${count})` : "Activity"}
      onClick={() =>
        void navigate({
          to: "/bots/$environmentId/$projectId/activity",
          params: { environmentId: project.environmentId, projectId: project.id },
        })
      }
    />
  );
}

function SettingsAction(props: { readonly project: EnvironmentProject }) {
  const navigate = useNavigate();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  return (
    <HeroAction
      icon={Settings2Icon}
      label="Settings"
      description="Bot settings"
      onClick={() =>
        void navigate({
          to: "/projects/$projectKey",
          params: { projectKey: deriveLogicalProjectKeyFromSettings(props.project, grouping) },
        })
      }
    />
  );
}

function HeroAction(props: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly description: string;
  readonly onClick: () => void;
}) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      aria-label={props.description}
      className="flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 rounded-xl bg-foreground/5 px-1 py-2 font-medium text-foreground/85 text-xs outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={props.onClick}
    >
      <Icon aria-hidden className="size-4" />
      <span className="max-w-full truncate">{props.label}</span>
    </button>
  );
}
