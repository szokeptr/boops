import {
  deriveBotActivity,
  resolveBotMainThreadId,
  type BotThreadRow,
} from "@t3tools/client-runtime/state/bot-list";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { furLookFor } from "@t3tools/shared/furAvatar";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, HistoryIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";
import { isElectron } from "../../env";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useChatThreadIds } from "../../state/chatChannels";
import { useProject, useQuietThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { RelativeTime } from "../RelativeTime";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { useNavLayout } from "../nav/navLayout";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotAvatar } from "./BotAvatar";
import { BotStatusLabel } from "./BotStatusLabel";

export function BotActivityPage(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const project = useProject({ environmentId: props.environmentId, projectId: props.projectId });
  const threads = useQuietThreadShells();
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const contentArea = workspaceAreaProps("home", 1, "Activity");
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {project === null ? (
        <>
          <WorkspacePageHeader electron={isElectron} />
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyTitle>Bot not found</EmptyTitle>
              <EmptyDescription>
                It may have been removed, or its machine is offline.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </>
      ) : (
        <BotActivityView
          project={project}
          threads={threads}
          localLastVisitedAt={localLastVisitedAt}
        />
      )}
    </SidebarInset>
  );
}

export function BotActivityView(props: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly localLastVisitedAt?: Readonly<Record<string, string>>;
}) {
  const { project } = props;
  // The navigation options keep the bot in reach, and have a back button of their own.
  const classic = useNavLayout() === "classic";
  const mainThreadId = resolveBotMainThreadId(project, props.threads);
  const chatThreadIds = useChatThreadIds(project.environmentId);
  const rows = deriveBotActivity({
    project,
    threads: props.threads,
    chatThreadIds,
    ...(props.localLastVisitedAt ? { localLastVisitedAt: props.localLastVisitedAt } : {}),
  });
  const { coat } = furLookFor(project.avatar, project.title);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <WorkspacePageHeader electron={isElectron} bare={!classic}>
        {mainThreadId === null || !classic ? null : (
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: project.environmentId, threadId: mainThreadId }}
            aria-label={`Back to ${project.title}`}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowLeftIcon aria-hidden className="size-4" />
          </Link>
        )}
      </WorkspacePageHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-1 pb-20 sm:px-8">
          <header data-bot-greets="" className="flex items-center gap-4">
            <BotAvatar
              avatar={project.avatar ?? null}
              name={project.title}
              status="idle"
              size={72}
            />
            <div className="min-w-0">
              <h1
                tabIndex={-1}
                data-workspace-focus-default
                className="truncate font-bold text-3xl tracking-tight outline-none"
              >
                {project.title}’s activity
              </h1>
              <p className="mt-1 text-muted-foreground text-sm">
                Routines, helpers and check-ins that ran without you.
              </p>
            </div>
          </header>
          {rows.length === 0 ? (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyTitle>No activity yet</EmptyTitle>
                <EmptyDescription>
                  Routines, helpers and check-ins show up here once they run.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul
              aria-label={`${project.title} activity`}
              className="-mx-3 mt-6 flex list-none flex-col gap-px"
              style={{ "--bot-coat": coat } as CSSProperties}
            >
              {rows.map((row) => (
                <BotActivityRow key={row.threadId} row={row} />
              ))}
            </ul>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function BotActivityRow(props: { readonly row: BotThreadRow }) {
  const { row } = props;
  return (
    <li className="list-none">
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: row.environmentId, threadId: row.threadId }}
        className="flex items-center gap-4 rounded-2xl p-3 text-sm outline-hidden transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {/* As wide as the bot above, so titles line up with the heading. */}
        <span className="flex w-18 shrink-0 justify-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-(--bot-coat)/20 text-foreground/80">
            <HistoryIcon aria-hidden className="size-4.5" />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("truncate", row.unread ? "font-semibold" : "font-medium")}>
            {row.title}
          </span>
          {row.preview === null ? null : (
            <span className="line-clamp-2 text-pretty text-muted-foreground">{row.preview}</span>
          )}
        </span>
        <BotStatusLabel status={row.status} className="text-xs" />
        {row.unread ? (
          <span
            aria-label="Unread"
            role="img"
            className="size-2 shrink-0 rounded-full bg-primary"
          />
        ) : null}
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          <RelativeTime timestamp={row.lastActivityAt} />
        </span>
      </Link>
    </li>
  );
}
