import {
  type BotConversationTab,
  type BotRow,
  type BotThreadRow,
  botAttention,
} from "@t3tools/client-runtime/state/bot-list";
import type { ThreadId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { BOT_ATTENTION_DOT, BotStatusLabel } from "../bots/BotStatusLabel";
import { RelativeTime } from "../RelativeTime";
import { navRowClassName } from "./NavControls";
import { foldedConversations } from "./nav.logic";
import type { BotPlaces } from "./navPlace";

/** Whatever is open wears its bot's colour; the element above sets `--bot-coat`. */
export const SELECTED_COAT_CLASS =
  "bg-(--bot-coat)/26 hover:bg-(--bot-coat)/26 dark:bg-(--bot-coat)/22 dark:hover:bg-(--bot-coat)/22";

export const ROOM_ROW_CLASS = cn(navRowClassName, "flex-col items-stretch! rounded-xl px-2 py-2");

/** A bot's conversations, the main one first. */
export function BotConversations(props: {
  readonly row: BotRow;
  readonly places: BotPlaces;
  readonly openThreadId: ThreadId | null;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { row, places } = props;
  const [all, setAll] = useState(false);
  const { side } = places;
  const shown = all ? side : foldedConversations(side, props.openThreadId);
  const rows = [...(places.main ? [places.main] : []), ...shown].map((tab) => (
    <ConversationRow
      key={tab.threadId}
      tab={tab}
      title={tab.main ? "Chat" : tab.title}
      fallback={tab.main ? row.lastMessagePreview : null}
      fromUser={tab.main && row.lastMessageFromUser}
      selected={props.openThreadId === tab.threadId}
      onNavigate={props.onNavigate}
    />
  ));
  return (
    <>
      {rows}
      {shown.length < side.length ? (
        <li>
          <button
            type="button"
            className={cn(navRowClassName, "h-8 rounded-lg px-2 text-muted-foreground text-sm")}
            onClick={() => setAll(true)}
          >
            {side.length - shown.length} more
          </button>
        </li>
      ) : null}
    </>
  );
}

function ConversationRow(props: {
  readonly tab: BotConversationTab;
  readonly title: string;
  readonly fallback: string | null;
  readonly fromUser: boolean;
  readonly selected: boolean;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { tab } = props;
  const attention = botAttention(tab);
  const preview = tab.preview ?? props.fallback;
  return (
    <li>
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: tab.environmentId, threadId: tab.threadId }}
        aria-current={props.selected ? "page" : undefined}
        className={cn(ROOM_ROW_CLASS, props.selected && SELECTED_COAT_CLASS)}
        onClick={props.onNavigate}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              attention === null ? "font-medium" : "font-semibold",
            )}
          >
            {props.title}
          </span>
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
            <RelativeTime compact timestamp={tab.lastActivityAt} />
          </span>
          {attention === null ? null : (
            <span
              role="img"
              aria-label={BOT_ATTENTION_DOT[attention].label}
              className={cn(
                "size-2 shrink-0 self-center rounded-full",
                BOT_ATTENTION_DOT[attention].className,
              )}
            />
          )}
        </span>
        <span className="flex min-w-0 text-muted-foreground text-sm">
          {tab.status === "idle" ? (
            <span className="truncate">
              {preview === null ? "No reply yet" : props.fromUser ? `You: ${preview}` : preview}
            </span>
          ) : (
            <BotStatusLabel status={tab.status} />
          )}
        </span>
      </Link>
    </li>
  );
}

export function ActivityRow(props: {
  readonly run: BotThreadRow;
  readonly openThreadId: ThreadId | null;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { run } = props;
  const selected = props.openThreadId === run.threadId;
  return (
    <li>
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: run.environmentId, threadId: run.threadId }}
        aria-current={selected ? "page" : undefined}
        className={cn(
          navRowClassName,
          "h-8 gap-2 rounded-lg px-2 text-sm",
          selected && SELECTED_COAT_CLASS,
        )}
        onClick={props.onNavigate}
      >
        <span className="min-w-0 flex-1 truncate text-foreground/85">{run.title}</span>
        <BotStatusLabel status={run.status} className="text-2xs" />
        <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
          <RelativeTime compact timestamp={run.lastActivityAt} />
        </span>
      </Link>
    </li>
  );
}
