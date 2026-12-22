import type { BotOpenItem } from "@t3tools/client-runtime/bot-details";
import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { taskTimeLabel } from "@t3tools/client-runtime/state/homePresentation";
import type { HomeFeedCardContent } from "@t3tools/contracts";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import type { HomeFeedEntry } from "~/state/homeFeed";

import { BotAvatar } from "../bots/BotAvatar";
import { BotTint } from "./HomeAskCard";
import { HomeRowActions } from "./HomeCardMenu";
import { type HomeCardActions, markDone } from "./homeFeedActions";
import { homeFeedCardAnchor, useChecklistTicks } from "./useChecklistTicks";

const TICK_CLASS_NAME =
  "flex shrink-0 items-center justify-center rounded-full transition-[background-color,border-color] duration-150";

function Tick(props: { readonly done: boolean; readonly small: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        TICK_CLASS_NAME,
        props.small ? "mt-0.5 size-4.5 border-2" : "size-5.5 border-2",
        props.done
          ? "border-foreground bg-foreground text-background"
          : "border-foreground/40 text-transparent group-hover/tick:border-foreground/70 group-hover/tick:text-foreground/50",
      )}
    >
      <CheckIcon className={props.small ? "size-2.5" : "size-3.5"} strokeWidth={3} />
    </span>
  );
}

/** Something to do: tick it off, put it off, or click it for the details. */
export function HomeTaskRow(props: {
  readonly task: BotOpenItem<HomeFeedEntry>;
  readonly bot: BotRow | null;
  readonly actions: HomeCardActions;
  /** The bot whose own panel this is, which already says whose it is. */
  readonly panelOf?: Pick<BotRow, "avatar" | "name">;
  readonly nowMs: number;
  readonly formatClock: (epochMs: number) => string;
}) {
  const { bot, actions, nowMs, formatClock, panelOf } = props;
  const inPanel = panelOf !== undefined;
  const { entry } = props.task;
  const { card, canAct } = entry;
  const { content } = card;
  const items = content.type === "checklist" ? content.items : null;
  const { checked, toggle } = useChecklistTicks(entry, items?.length ?? 0, actions.update);
  const [expanded, setExpanded] = useState(false);
  const [done, setDone] = useState(false);
  const time = dueLabel(content, nowMs, formatClock);
  const urgent = time === "Overdue" ? time : card.priority === "high" ? "Important" : null;
  const details = [
    time === "Overdue" ? null : time,
    items === null ? null : `${checked.size} of ${items.length} done`,
    content.type === "event" ? (content.location ?? null) : null,
    inPanel ? null : (bot?.name ?? "A bot"),
  ].filter((part) => part !== null && part !== undefined);
  const body = "body" in content ? content.body : undefined;
  const finish = () => {
    setDone(true);
    void markDone(entry, actions.hide).finally(() => setDone(false));
  };
  return (
    <li
      id={inPanel ? undefined : homeFeedCardAnchor(entry)}
      data-bot-greets=""
      className={cn(
        "group/row relative transition-colors target:bg-accent/70",
        inPanel
          ? "isolate mx-2.5 overflow-hidden rounded-2xl bg-card p-3 text-card-foreground"
          : "-mx-3 rounded-2xl px-3 py-2.5 hover:bg-accent/50",
      )}
    >
      {panelOf ? <BotTint bot={panelOf} /> : null}
      <div className={cn("relative flex items-start", inPanel ? "gap-2.5" : "gap-3")}>
        {items === null ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={done}
            aria-label={`Mark ${content.title} done`}
            disabled={!canAct || done}
            className="group/tick -m-1 cursor-pointer rounded-full p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
            onClick={finish}
          >
            <Tick done={done} small={inPanel} />
          </button>
        ) : inPanel ? null : (
          <ProgressRing part={checked.size / items.length} />
        )}
        <button
          type="button"
          aria-expanded={body ? expanded : undefined}
          className={cn(
            "min-w-0 flex-1 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            body ? "cursor-pointer" : "cursor-default",
          )}
          onClick={() => setExpanded(!expanded)}
        >
          <span
            className={cn(
              "block text-pretty font-semibold text-sm leading-5.5",
              done && "text-muted-foreground line-through",
            )}
          >
            {content.title}
          </span>
          <span className="mt-0.5 block text-muted-foreground text-xs">
            {urgent ? (
              <span className="font-semibold text-warning-foreground">{urgent}</span>
            ) : null}
            {urgent ? " · " : null}
            {details.join(" · ")}
          </span>
          {body ? (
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
              {body}
            </span>
          ) : null}
        </button>
        {inPanel ? (
          <div className="absolute -end-1.5 -top-1.5 rounded-lg bg-popover opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            <HomeRowActions entry={entry} bot={null} actions={actions} />
          </div>
        ) : (
          <HomeRowActions entry={entry} bot={bot} actions={actions} />
        )}
        {bot && !inPanel ? (
          <BotAvatar
            avatar={bot.avatar}
            name={bot.name}
            status={bot.status === "hatching" ? "idle" : bot.status}
            size={36}
          />
        ) : null}
      </div>
      {items === null ? null : (
        <ul className={cn("relative mt-1", !inPanel && "ps-8.5")}>
          {items.map((item, index) => (
            <li key={item}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked.has(index)}
                disabled={!canAct}
                className={cn(
                  "group/tick flex w-full cursor-pointer items-start rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default",
                  inPanel ? "gap-2 py-1 text-sm" : "gap-2.5 py-1.5 text-sm",
                )}
                onClick={() => toggle(index, !checked.has(index))}
              >
                <Tick done={checked.has(index)} small />
                <span
                  className={cn(
                    "min-w-0 flex-1",
                    inPanel ? "leading-5" : "leading-5.5",
                    checked.has(index) && "text-muted-foreground line-through",
                  )}
                >
                  {item}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function dueLabel(
  content: HomeFeedCardContent,
  nowMs: number,
  formatClock: (epochMs: number) => string,
): string | null {
  if (content.type === "event") return taskTimeLabel(content, nowMs, formatClock);
  if (content.type === "reminder" && content.at !== undefined) {
    return taskTimeLabel({ type: content.type, at: content.at }, nowMs, formatClock);
  }
  return null;
}

const RING_RADIUS = 9.8;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function ProgressRing(props: { readonly part: number }) {
  return (
    <svg aria-hidden viewBox="0 0 22 22" className="size-5.5 shrink-0 -rotate-90 text-foreground">
      <circle
        cx={11}
        cy={11}
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.18}
        strokeWidth={2.4}
      />
      <circle
        cx={11}
        cy={11}
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeDasharray={`${RING_LENGTH * props.part} ${RING_LENGTH}`}
        className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
        opacity={props.part > 0 ? 1 : 0}
      />
    </svg>
  );
}
