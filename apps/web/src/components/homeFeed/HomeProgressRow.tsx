import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  type ProgressEntry,
  progressLink,
  progressThreadId,
} from "@t3tools/client-runtime/state/progress";
import type { ProgressItem, ThreadId } from "@t3tools/contracts";
import {
  type ProgressFlagTone,
  progressSteps,
  type ProgressStepState,
  progressView,
} from "@t3tools/shared/progress";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CheckIcon,
  EllipsisIcon,
  EyeOffIcon,
  MessageCircleIcon,
  MinusIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { useHideProgress } from "~/state/progress";

import { BotAvatar } from "../bots/BotAvatar";
import { useOpenBot } from "../bots/useBotRoster";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { BotTint } from "./HomeAskCard";
import { ProgressRing } from "./ProgressRing";

const FLAG_TONES: Record<ProgressFlagTone, string> = {
  attention: "text-warning-foreground",
  danger: "text-destructive-foreground",
  muted: "text-foreground/80",
};

/** How it goes, at a glance: filled as far as it is, or how it ended. */
export function ProgressMark(props: {
  readonly item: ProgressItem;
  readonly part: number | null;
  readonly small?: boolean;
}) {
  const { state } = props.item;
  const size = props.small ? "size-4" : "size-5.5";
  if (state === "working" || state === "waiting") {
    return <ProgressRing part={props.part} className={size} />;
  }
  const Icon = state === "done" ? CheckIcon : state === "stopped" ? MinusIcon : XIcon;
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-bold",
        size,
        state === "needs-you" && "bg-warning text-white text-xs",
        state === "failed" && "bg-destructive text-white",
        state === "done" && "bg-foreground text-background",
        state === "stopped" && "bg-foreground/15 text-foreground/70",
      )}
    >
      {state === "needs-you" ? (
        "!"
      ) : (
        <Icon className={props.small ? "size-2.5" : "size-3.5"} strokeWidth={3} />
      )}
    </span>
  );
}

function Steps(props: { readonly item: ProgressItem }) {
  const steps = progressSteps(props.item);
  if (steps.length === 0) return null;
  const tone: Record<ProgressStepState, string> = {
    done: "text-muted-foreground",
    current: "font-medium",
    failed: "font-medium text-destructive-foreground",
    next: "text-muted-foreground",
  };
  return (
    <ol className="mt-2 flex flex-col gap-1.5">
      {steps.map(({ label, state }) => (
        <li key={label} className={cn("flex items-center gap-2 text-sm", tone[state])}>
          <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
            {state === "done" ? (
              <CheckIcon className="size-3.5" strokeWidth={2.5} />
            ) : state === "failed" ? (
              <XIcon className="size-3.5" strokeWidth={2.5} />
            ) : (
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  state === "current" ? "bg-foreground" : "bg-foreground/25",
                )}
              />
            )}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** One piece of work: where it stands and when it will be done. Click it for its steps. */
export function HomeProgressRow(props: {
  readonly entry: ProgressEntry;
  readonly bot: BotRow | null;
  readonly nowMs: number;
  readonly formatClock: (epochMs: number) => string;
  /** The bot whose own panel this is, which already says whose it is. */
  readonly panelOf?: Pick<BotRow, "avatar" | "name"> & { readonly mainThreadId: ThreadId | null };
}) {
  const { entry, bot, panelOf } = props;
  const { item } = entry;
  const inPanel = panelOf !== undefined;
  const [expanded, setExpanded] = useState(false);
  const view = progressView(item, props.nowMs, props.formatClock);
  const details = [...view.facts, inPanel ? null : (bot?.name ?? "A bot")].filter(
    (part) => part !== null,
  );
  const ended = item.state === "done" || item.state === "stopped";
  const hasMore = item.steps.length > 0 || item.note !== null;
  return (
    <li
      data-bot-greets=""
      data-progress-state={item.state}
      className={cn(
        "group/row relative",
        inPanel
          ? "isolate mx-2.5 overflow-hidden rounded-2xl bg-card p-3 text-card-foreground"
          : "-mx-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-accent/50",
      )}
    >
      {panelOf ? <BotTint bot={panelOf} /> : null}
      <div className={cn("relative flex items-start", inPanel ? "gap-2.5" : "gap-3")}>
        <span className={inPanel ? "pt-0.5" : undefined}>
          <ProgressMark item={item} part={view.part} small={inPanel} />
        </span>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={hasMore ? expanded : undefined}
            className={cn(
              "block w-full rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              hasMore ? "cursor-pointer" : "cursor-default",
            )}
            onClick={() => setExpanded(!expanded)}
          >
            <span
              className={cn(
                "block text-pretty font-semibold text-sm leading-5.5",
                ended && "text-foreground/75",
              )}
            >
              {item.title}
            </span>
            <span className="mt-0.5 block text-muted-foreground text-xs tabular-nums">
              {view.flag ? (
                <span className={cn("font-semibold", FLAG_TONES[view.flag.tone])}>
                  {view.flag.label}
                </span>
              ) : null}
              {view.flag ? " · " : null}
              {details.join(" · ")}
            </span>
            {item.note ? (
              <span
                className={cn(
                  "mt-1 block text-foreground/75 text-sm",
                  expanded
                    ? "whitespace-pre-wrap text-pretty"
                    : inPanel
                      ? "line-clamp-2"
                      : "line-clamp-1",
                )}
              >
                {item.note}
              </span>
            ) : null}
          </button>
          {expanded ? <Steps item={item} /> : null}
        </div>
        <div
          className={
            inPanel
              ? "absolute -end-1.5 -top-1.5 rounded-lg bg-popover opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100"
              : "flex shrink-0 items-center opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100"
          }
        >
          <ProgressMenu
            entry={entry}
            bot={bot}
            conversationId={(panelOf ?? bot)?.mainThreadId ?? null}
          />
        </div>
        {bot && !inPanel ? (
          <BotAvatar
            avatar={bot.avatar}
            name={bot.name}
            status={bot.status === "hatching" ? "idle" : bot.status}
            size={36}
          />
        ) : null}
      </div>
    </li>
  );
}

function ProgressMenu(props: {
  readonly entry: ProgressEntry;
  readonly bot: BotRow | null;
  /** The bot's conversation, which has an item of its own or is already open. */
  readonly conversationId: ThreadId | null;
}) {
  const { entry, bot } = props;
  const { environmentId, item } = entry;
  const navigate = useNavigate();
  const openBot = useOpenBot();
  const hide = useHideProgress();
  const threadId = progressThreadId(item);
  const link = progressLink(item);
  const opensWork = threadId !== null && threadId !== props.conversationId;
  if (!opensWork && link === null && bot === null && !entry.canAct) return null;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost-muted" size="icon-sm" aria-label={`Actions for ${item.title}`} />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {opensWork ? (
          <MenuItem
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: { environmentId, threadId },
              })
            }
          >
            <ArrowUpRightIcon />
            Watch it work
          </MenuItem>
        ) : null}
        {link !== null ? (
          <MenuItem render={<a href={link} target="_blank" rel="noreferrer" />}>
            <ArrowUpRightIcon />
            Watch it work
          </MenuItem>
        ) : null}
        {bot !== null ? (
          <MenuItem onClick={() => void openBot(bot)}>
            <MessageCircleIcon />
            Open conversation
          </MenuItem>
        ) : null}
        {entry.canAct ? (
          <MenuItem onClick={() => void hide(entry)}>
            <EyeOffIcon />
            Hide
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
