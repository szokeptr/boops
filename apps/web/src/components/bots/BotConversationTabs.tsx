import {
  botAttention,
  deriveBotConversations,
  type BotConversationTab,
} from "@t3tools/client-runtime/state/bot-list";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { PlusIcon, SquarePenIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useChatThreadIds } from "../../state/chatChannels";
import { useQuietThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { WorkspaceBreadcrumbText } from "../WorkspaceBreadcrumb";
import { BOT_ATTENTION_DOT } from "./BotStatusLabel";
import { useNavLayout } from "../nav/navLayout";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

const MAIN_TAB_LABEL = "Chat";

const TAB_CLASS_NAME =
  "flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * The bot's conversations as tabs, once it has more than its main one or a new one is being
 * written. The header renders the active tab, so it keeps its title menu.
 */
export function BotConversationTabs(props: {
  readonly project: EnvironmentProject;
  readonly activeThreadId: ThreadId;
  /** A new conversation being written, not yet on the server. */
  readonly drafting: boolean;
  /** Renders the active tab; without a label it shows the thread's title. */
  readonly renderActiveTab: (label?: ReactNode) => ReactNode;
  readonly onNewConversation: () => void;
}) {
  const threads = useQuietThreadShells();
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const chatThreadIds = useChatThreadIds(props.project.environmentId);
  const tabs = deriveBotConversations({
    project: props.project,
    threads,
    localLastVisitedAt,
    chatThreadIds,
    openThreadId: props.activeThreadId,
  });
  // Beside a name rather than other tabs, a plus would read as adding to the bot.
  const lone = tabs.length + (props.drafting ? 1 : 0) < 2;
  const newConversationButton = (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`New conversation with ${props.project.title}`}
            onClick={props.onNewConversation}
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-hidden hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        {lone ? (
          <SquarePenIcon aria-hidden className="size-4" />
        ) : (
          <PlusIcon aria-hidden className="size-4" />
        )}
      </TooltipTrigger>
      <TooltipPopup side="bottom">New conversation</TooltipPopup>
    </Tooltip>
  );
  const classic = useNavLayout() === "classic";
  // A lone "Chat" tab says nothing the bot's name does not.
  if (lone) return newConversationButton;
  const activeIsMain = tabs.some((tab) => tab.threadId === props.activeThreadId && tab.main);
  const activeTab = props.renderActiveTab(
    activeIsMain ? <WorkspaceBreadcrumbText>{MAIN_TAB_LABEL}</WorkspaceBreadcrumbText> : undefined,
  );
  return (
    <>
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
      <ScrollArea
        radius="none"
        hideScrollbars
        scrollFade
        className={cn("min-w-0", classic ? "flex-1" : "h-full w-fit flex-initial")}
      >
        <nav
          aria-label={`${props.project.title} conversations`}
          className="flex h-full w-max min-w-full items-center gap-1"
        >
          {tabs.map((tab) =>
            tab.threadId === props.activeThreadId ? (
              <ActiveTab key={tab.threadId}>{activeTab}</ActiveTab>
            ) : (
              <ConversationTab
                key={tab.threadId}
                tab={tab}
                title={tab.main ? MAIN_TAB_LABEL : tab.title}
              />
            ),
          )}
          {props.drafting ? <ActiveTab>{activeTab}</ActiveTab> : null}
          {classic ? newConversationButton : null}
        </nav>
      </ScrollArea>
      {classic ? null : newConversationButton}
    </>
  );
}

function ActiveTab(props: { readonly children: ReactNode }) {
  return (
    <div aria-current="page" className={cn(TAB_CLASS_NAME, "bg-accent text-foreground")}>
      {props.children}
    </div>
  );
}

function ConversationTab(props: { readonly tab: BotConversationTab; readonly title: string }) {
  const { tab } = props;
  const attention = botAttention(tab);
  const marker = attention === null ? null : BOT_ATTENTION_DOT[attention];
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: tab.environmentId, threadId: tab.threadId }}
      className={cn(
        TAB_CLASS_NAME,
        "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        tab.unread && "font-medium text-foreground",
      )}
    >
      <span className="min-w-0 truncate">{props.title}</span>
      {marker === null ? null : (
        <span
          role="img"
          aria-label={marker.label}
          className={cn("size-1.5 shrink-0 rounded-full", marker.className)}
        />
      )}
    </Link>
  );
}
