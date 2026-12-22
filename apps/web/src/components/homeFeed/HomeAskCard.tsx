import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { progressQuestion } from "@t3tools/client-runtime/state/progress";
import type { HomeFeedCardContent, HomeFeedResponse } from "@t3tools/contracts";
import { furLookFor } from "@t3tools/shared/furAvatar";
import { ArrowUpIcon, CheckIcon, MessageCircleIcon, PencilLineIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";

import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { HomeCardMenu } from "./HomeCardMenu";
import { ProgressMenu } from "./ProgressMenu";
import type { HomeCardActions } from "./homeFeedActions";
import { questionChoices, suggestionLabels } from "./homeFeed.logic";
import { homeFeedCardAnchor } from "./useChecklistTicks";
import type { Answering, Ask, LineBot } from "./useHomeBriefing";

type OnAnswer = (
  ask: Exclude<Ask, { type: "conversation" }>,
  response: HomeFeedResponse,
  text: string,
) => void;

/** What a bot asks, in one line. */
export function askTitle(ask: Ask): string {
  switch (ask.type) {
    case "card":
      return ask.entry.card.content.title;
    case "progress":
      return ask.entry.item.note ?? "Waiting for you in its conversation";
    case "conversation":
      return ask.waiting.preview ?? "Waiting for you in its conversation";
  }
}

const askedAt = (ask: Ask) =>
  ask.type === "card"
    ? ask.entry.card.updatedAt
    : ask.type === "progress"
      ? ask.entry.item.updatedAt
      : ask.waiting.since;

/** Lays the bot's own colour over the card, light enough that text on it stays readable. */
export function BotTint(props: {
  readonly bot: Pick<BotRow, "avatar" | "name"> | null;
  readonly faint?: boolean;
}) {
  const { bot } = props;
  if (bot === null) return null;
  const { coat } = furLookFor(bot.avatar, bot.name);
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 bg-(--bot-coat) transition-colors duration-300 motion-reduce:transition-none",
        props.faint ? "opacity-12 dark:opacity-9" : "opacity-20 dark:opacity-16",
      )}
      style={{ "--bot-coat": coat } as CSSProperties}
    />
  );
}

/** The one open question, with the next one tucked under it. */
export function HomeAskCard(props: {
  readonly order: readonly [LineBot, ...LineBot[]];
  readonly answering: Answering | null;
  readonly actions: HomeCardActions;
  readonly onAnswer: OnAnswer;
  readonly onOpen: (bot: LineBot, ask: Ask) => void;
  readonly onPass: () => void;
}) {
  const [front, next] = props.order;
  const [ask] = front.asks;
  const name = front.bot?.name ?? "A bot";
  // What the question is about, when it comes from work in flight.
  const body =
    ask.type === "card"
      ? ask.entry.card.content.body
      : ask.type === "progress"
        ? `For “${ask.entry.item.title}”`
        : undefined;
  return (
    <div>
      <article
        id={ask.type === "card" ? homeFeedCardAnchor(ask.entry) : undefined}
        aria-label={`${name}: ${askTitle(ask)}`}
        className="relative isolate z-1 overflow-hidden rounded-3xl bg-card text-card-foreground"
      >
        <BotTint bot={front.bot} />
        <div
          key={ask.key}
          className="relative flex flex-col gap-4 p-5 transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none"
        >
          <header className="flex flex-col gap-1.5">
            <div className="flex min-h-7 items-center gap-2 text-sm">
              <span className="truncate font-semibold">{name}</span>
              <span className="shrink-0 text-foreground/70">
                <RelativeTime compact timestamp={askedAt(ask)} />
              </span>
              {ask.type === "card" && ask.entry.card.priority === "high" ? (
                <span className="flex shrink-0 items-center gap-1.5 font-semibold">
                  <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                  Important
                </span>
              ) : null}
              {front.asks.length > 1 ? (
                <span className="shrink-0 text-foreground/70">1 of {front.asks.length}</span>
              ) : null}
              <span className="flex-1" />
              {ask.type === "card" ? (
                <HomeCardMenu entry={ask.entry} bot={front.bot} actions={props.actions} />
              ) : ask.type === "progress" ? (
                <ProgressMenu entry={ask.entry} bot={front.bot} />
              ) : null}
            </div>
            <h2 className="text-pretty font-bold text-2xl leading-tight tracking-tight">
              {askTitle(ask)}
            </h2>
            {body ? (
              <p className="whitespace-pre-wrap text-pretty text-foreground/80 text-sm">{body}</p>
            ) : null}
          </header>
          <AskBody
            bot={front}
            ask={ask}
            answering={props.answering}
            onAnswer={props.onAnswer}
            onOpen={() => props.onOpen(front, ask)}
          />
        </div>
      </article>
      {next ? (
        <NextAsk next={next} disabled={props.answering !== null} onPass={props.onPass} />
      ) : null}
    </div>
  );
}

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=dialog]") !==
    null;

/** Runs `onKey` for bare keys pressed while nothing else is using the keyboard. */
function useHomeKey(onKey: (key: string) => boolean) {
  const handle = useStableCallback((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      isCommandPaletteOpen() ||
      isTyping(event.target)
    ) {
      return;
    }
    if (onKey(event.key)) event.preventDefault();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for answering from the keyboard
  useEffect(() => {
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [handle]);
}

function KeyHint(props: { readonly children: ReactNode; readonly inverted?: boolean }) {
  return (
    <kbd
      aria-hidden
      className={cn(
        "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md px-1 font-sans font-medium text-xs tabular-nums pointer-coarse:hidden",
        props.inverted ? "bg-background/20" : "bg-foreground/8 text-foreground/65",
      )}
    >
      {props.children}
    </kbd>
  );
}

function NextAsk(props: {
  readonly next: LineBot;
  readonly disabled: boolean;
  readonly onPass: () => void;
}) {
  const { next } = props;
  useHomeKey((key) => {
    if (key !== "ArrowRight" || props.disabled) return false;
    props.onPass();
    return true;
  });
  return (
    <button
      type="button"
      aria-label={`Next: ${next.bot?.name ?? "A bot"}, ${askTitle(next.asks[0])}`}
      disabled={props.disabled}
      className="group/next relative isolate -mt-6 flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-b-3xl bg-card px-5 pt-9 pb-3 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
      onClick={props.onPass}
    >
      <BotTint bot={next.bot} faint />
      <span className="relative shrink-0 font-semibold text-foreground/70">Next</span>
      <span className="relative min-w-0 flex-1 truncate text-foreground/85 group-hover/next:text-foreground">
        {askTitle(next.asks[0])}
      </span>
      <span className="relative">
        <KeyHint>→</KeyHint>
      </span>
    </button>
  );
}

function AskBody(props: {
  readonly bot: LineBot;
  readonly ask: Ask;
  readonly answering: Answering | null;
  readonly onAnswer: OnAnswer;
  readonly onOpen: () => void;
}) {
  const { ask, answering } = props;
  if (answering?.phase === "sent") {
    return (
      <div
        role="status"
        className="flex flex-col items-end gap-1 transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
      >
        <p className="max-w-4/5 whitespace-pre-wrap rounded-2xl rounded-br-md bg-foreground px-3.5 py-2 text-background text-sm">
          {answering.text}
        </p>
        <p className="text-foreground/70 text-xs">Sent to {props.bot.bot?.name ?? "the bot"}</p>
      </div>
    );
  }
  if (ask.type !== "conversation" && ask.entry.canAct) {
    // The line only holds questions and suggestions, which always offer an answer.
    return (
      <AskChoices
        content={ask.type === "card" ? ask.entry.card.content : progressQuestion(ask.entry.item)}
        shortcuts
        answering={answering}
        onAnswer={(response, text) => props.onAnswer(ask, response, text)}
      />
    );
  }
  if (props.bot.bot === null) return null;
  return (
    <div>
      <Button variant="contrast" onClick={props.onOpen}>
        <MessageCircleIcon />
        Open conversation
      </Button>
    </div>
  );
}

interface AnswerProps {
  /** Answers with the number keys. Only Home does; a conversation's keys belong to its composer. */
  readonly shortcuts: boolean;
  readonly answering: { readonly text: string } | null;
  readonly onAnswer: (response: HomeFeedResponse, text: string) => void;
}

/** The ways to answer a question or a suggestion; nothing for any other card. */
export function AskChoices(props: AnswerProps & { readonly content: HomeFeedCardContent }) {
  const { content, ...answer } = props;
  if (content.type === "suggestion") {
    const labels = suggestionLabels(content);
    return (
      <Choices
        {...answer}
        columns
        choices={[
          { label: labels.accept, response: { type: "decision", accepted: true }, filled: true },
          { label: labels.decline, response: { type: "decision", accepted: false } },
        ]}
        allowText={false}
      />
    );
  }
  if (content.type !== "question") return null;
  const { options, allowText } = questionChoices(content);
  return (
    <Choices
      {...answer}
      choices={options.map((option) => ({
        label: option,
        response: { type: "answer", text: option },
      }))}
      allowText={allowText}
    />
  );
}

interface Choice {
  readonly label: string;
  readonly response: HomeFeedResponse;
  readonly filled?: boolean;
}

const COLUMN_LABEL_LENGTH = 30;

/** The answers. Once one is picked it fills and the rest step back. */
function Choices(
  props: AnswerProps & {
    readonly choices: ReadonlyArray<Choice>;
    readonly columns?: boolean;
    readonly allowText: boolean;
  },
) {
  const { choices, allowText, answering, shortcuts } = props;
  const [typing, setTyping] = useState(false);
  const pick = (choice: Choice) => props.onAnswer(choice.response, choice.label);
  // Short answers sit two to a row; one long one would wrap there, so then none do.
  const fitsColumns =
    choices.length > 2 && choices.every((choice) => choice.label.length <= COLUMN_LABEL_LENGTH);
  useHomeKey((key) => {
    if (!shortcuts || answering !== null || !/^[1-9]$/.test(key)) return false;
    const index = Number(key) - 1;
    const choice = choices[index];
    if (choice) pick(choice);
    else if (allowText && index === choices.length && choices.length > 0) setTyping(true);
    else return false;
    return true;
  });
  if (allowText && (choices.length === 0 || typing)) {
    return (
      <AnswerField
        autoFocus={typing}
        busy={answering !== null}
        onSend={(text) => props.onAnswer({ type: "answer", text }, text)}
        onLeave={() => setTyping(false)}
      />
    );
  }
  return (
    <div
      className={cn(
        "grid gap-1.5",
        (props.columns || (shortcuts && fitsColumns)) && "grid-cols-2 *:last:odd:col-span-2",
      )}
    >
      {choices.map((choice, index) => {
        const chosen = answering !== null && answering.text === choice.label;
        const filled = answering === null ? choice.filled === true : chosen;
        return (
          <button
            key={choice.label}
            type="button"
            disabled={answering !== null}
            aria-busy={chosen || undefined}
            aria-keyshortcuts={shortcuts ? String(index + 1) : undefined}
            className={cn(
              shortcuts ? "min-h-10 rounded-xl ps-2.5 pe-3.5" : "min-h-9 rounded-lg px-3",
              "flex cursor-pointer items-center gap-2.5 py-2 text-start font-medium text-sm outline-none transition-[background-color,opacity] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default",
              filled
                ? "bg-foreground text-background hover:bg-foreground/90"
                : "bg-white/70 hover:bg-white dark:bg-white/8 dark:hover:bg-white/14",
              answering !== null && !chosen && "opacity-30",
            )}
            onClick={() => pick(choice)}
          >
            {shortcuts ? <KeyHint inverted={filled}>{index + 1}</KeyHint> : null}
            <span className="min-w-0 flex-1">{choice.label}</span>
            {chosen ? <CheckIcon className="size-4 shrink-0" /> : null}
          </button>
        );
      })}
      {allowText ? (
        <button
          type="button"
          disabled={answering !== null}
          className={cn(
            shortcuts ? "min-h-10 rounded-xl ps-2.5 pe-3.5" : "min-h-9 rounded-lg px-3",
            "flex cursor-pointer items-center gap-2.5 text-start text-foreground/75 text-sm outline-none transition-[background-color,color,opacity] hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default",
            answering !== null && "opacity-30",
          )}
          onClick={() => setTyping(true)}
        >
          {shortcuts ? (
            <KeyHint>{choices.length + 1}</KeyHint>
          ) : (
            <PencilLineIcon className="size-4 shrink-0" />
          )}
          <span className="flex-1">Something else…</span>
        </button>
      ) : null}
    </div>
  );
}

function AnswerField(props: {
  readonly autoFocus: boolean;
  readonly busy: boolean;
  readonly onSend: (text: string) => void;
  /** Left empty, so the choices come back. */
  readonly onLeave: () => void;
}) {
  const [text, setText] = useState("");
  const trimmed = text.trim();
  return (
    <form
      className={cn(
        "relative rounded-3xl bg-white/70 focus-within:ring-2 focus-within:ring-foreground/20 focus-within:ring-inset dark:bg-white/8",
        props.busy && "opacity-60",
      )}
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed !== "" && !props.busy) props.onSend(trimmed);
      }}
    >
      <textarea
        aria-label="Your answer"
        placeholder="Your answer"
        rows={1}
        autoFocus={props.autoFocus}
        disabled={props.busy}
        maxLength={2_000}
        value={text}
        className="field-sizing-content block max-h-40 min-h-11 w-full resize-none bg-transparent py-3 ps-4 pe-13 text-sm leading-5 outline-none placeholder:text-foreground/60"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          if (trimmed === "") props.onLeave();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            props.onLeave();
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <button
        type="submit"
        aria-label="Send answer"
        disabled={props.busy || trimmed === ""}
        className="absolute end-1.5 bottom-1.5 flex size-8 cursor-pointer items-center justify-center rounded-full bg-foreground text-background outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default disabled:opacity-25"
      >
        <ArrowUpIcon className="size-4" />
      </button>
    </form>
  );
}
