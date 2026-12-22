import type { BotRow, BotStatus } from "@t3tools/client-runtime/state/bot-list";
import { furFeetInset, furLookFor } from "@t3tools/shared/furAvatar";

import { cn } from "~/lib/utils";

import { BotAvatar } from "../bots/BotAvatar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { LineBot } from "./useHomeBriefing";

const FACE = 104;
const WAITING_SCALE = 0.58;
// How far the feet overlap the card, so a bot stands on it rather than above it.
const STANCE = 6;
const EDGE = 16;
const GAP = 4;

export const feetOf = (bot: Pick<BotRow, "avatar" | "name"> | null) =>
  furFeetInset(furLookFor(bot?.avatar, bot?.name ?? ""));

/** The bots waiting on the user, standing on the card: the one asking in front, full size. */
export function WaitingLine(props: {
  readonly order: ReadonlyArray<LineBot>;
  /** The front bot's answer has gone out, so it cheers. */
  readonly answered: boolean;
  readonly questionOf: (bot: LineBot) => string;
  readonly onSelect: (bot: LineBot, front: boolean) => void;
}) {
  const small = FACE * WAITING_SCALE;
  return (
    <ul
      aria-label="Bots waiting for you"
      className="pointer-events-none relative z-10 list-none"
      style={{ height: FACE }}
    >
      {props.order.map((bot, index) => {
        const front = index === 0;
        const name = bot.bot?.name ?? "A bot";
        const scale = front ? 1 : WAITING_SCALE;
        const left = front ? EDGE : EDGE + FACE + GAP + (index - 1) * (small + GAP);
        const down = (FACE * feetOf(bot.bot) + STANCE) * scale;
        return (
          <li
            key={bot.key}
            className="absolute bottom-0 left-0 origin-bottom-left transition-transform duration-400 ease-out motion-reduce:transition-none"
            style={{ transform: `translate(${left}px, ${down}px) scale(${scale})` }}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    data-bot-greets=""
                    aria-label={`${name}: ${props.questionOf(bot)}`}
                    aria-pressed={front}
                    className={cn(
                      "pointer-events-auto block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      !front &&
                        "transition-transform duration-200 hover:-translate-y-1.5 motion-reduce:transition-none",
                    )}
                    onClick={() => props.onSelect(bot, front)}
                  />
                }
              >
                <BotAvatar
                  avatar={bot.bot?.avatar ?? null}
                  name={name}
                  // Stepping up waves and an answer hops; the rest of the line stands still.
                  status={front && !props.answered ? "needs-you" : "idle"}
                  size={FACE}
                />
              </TooltipTrigger>
              <TooltipPopup side="top">
                {front ? `Open ${name}’s conversation` : `${name}: ${props.questionOf(bot)}`}
              </TooltipPopup>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

const CREW_FACE = 64;
const CREW_MAX = 9;
const CREW_RANK: Partial<Record<BotStatus, number>> = { working: 0, dozing: 2 };

/** Every bot, each doing what it is really doing, for when none of them is waiting. */
export function CrewLine(props: {
  readonly bots: ReadonlyArray<BotRow>;
  readonly onSelect: (bot: BotRow) => void;
}) {
  const crew = props.bots
    .toSorted((a, b) => (CREW_RANK[a.status] ?? 1) - (CREW_RANK[b.status] ?? 1))
    .slice(0, CREW_MAX);
  return (
    <ul
      aria-label="Your bots"
      className="pointer-events-none relative z-10 flex list-none justify-center px-4"
    >
      {crew.map((bot) => (
        <li
          key={bot.key}
          className="min-w-0 shrink"
          style={{ transform: `translateY(${CREW_FACE * feetOf(bot) + STANCE / 2}px)` }}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  data-bot-greets=""
                  aria-label={bot.status === "working" ? `${bot.name}, working` : bot.name}
                  className="pointer-events-auto block cursor-pointer rounded-full outline-none transition-transform duration-200 hover:-translate-y-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none"
                  onClick={() => props.onSelect(bot)}
                />
              }
            >
              <BotAvatar
                avatar={bot.avatar}
                name={bot.name}
                status={bot.status === "hatching" ? "idle" : bot.status}
                size={CREW_FACE}
              />
            </TooltipTrigger>
            <TooltipPopup side="top">
              {bot.status === "working" ? `${bot.name} is working` : bot.name}
            </TooltipPopup>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
