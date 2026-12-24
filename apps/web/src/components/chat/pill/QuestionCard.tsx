import {
  type PendingUserInputDraftAnswer,
  type QuestionCardView,
  stepSentView,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { RuntimeRequestId, ScopedThreadRef } from "@t3tools/contracts";
import { CheckIcon, ChevronLeftIcon } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { markdownProseDirection, textDirection } from "~/textDirection";
import type { PendingUserInput } from "../../../session-logic";
import ChatMarkdown from "../../ChatMarkdown";
import { Button } from "../../ui/button";
import { accentStyle, type BotAccent } from "../BotAnsweredQuestionCard";
import { usePendingQuestionAnswering } from "../usePendingQuestionAnswering";

const NO_SHORTCUT = () => null;

export interface QuestionCardProps {
  readonly prompt: PendingUserInput;
  readonly cwd?: string | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly disabled: boolean;
  readonly isResponding: boolean;
  readonly answers: Record<string, PendingUserInputDraftAnswer>;
  readonly questionIndex: number;
  readonly onToggleOption: (questionId: string, optionValue: string) => void;
  readonly onAdvance: () => void;
  readonly onBack: () => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => void;
  readonly onChangeCustomAnswer: (questionId: string, value: string) => void;
  /** The bot's colour, which a picked option wears. */
  readonly accent: BotAccent | null;
}

/**
 * A question and its answers, for the pill's card, one question at a time. A single choice sends
 * at once; "Something else" opens a field for the user's own words.
 */
export function QuestionCard(props: QuestionCardProps) {
  const { accent, onAdvance, onChangeCustomAnswer, prompt } = props;
  const [sent, setSent] = useState<QuestionCardView | null>(null);
  const live = { drafts: props.answers, questionIndex: props.questionIndex };
  const nextSent = stepSentView(sent, {
    questions: prompt.questions,
    live,
    responding: props.isResponding,
  });
  if (nextSent !== sent) setSent(nextSent);
  const view = nextSent ?? live;
  const { progress, activeQuestion, selectOption, isOptionSelected } = usePendingQuestionAnswering({
    prompt,
    disabled: props.disabled,
    isResponding: props.isResponding,
    answers: view.drafts,
    questionIndex: view.questionIndex,
    onToggleOption: props.onToggleOption,
    onAdvance,
    // Letters would pick, and send, whatever a user starts typing before focusing the composer.
    shortcutsEnabled: false,
    shortcutIndex: NO_SHORTCUT,
  });
  const [customOpenQuestionId, setCustomOpenQuestionId] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a control that leaves with its question drops the browser's focus, which belongs in the card
  useLayoutEffect(() => {
    if (focused.current && document.activeElement === document.body) root.current?.focus();
  });
  if (!activeQuestion) return null;

  const { options } = activeQuestion;
  const disabled = props.disabled || prompt.responseCapability === "not_resumable";
  // Locked, not disabled, while an answer is on its way: a disabled field drops the focus that
  // goes to the composer when the card closes.
  const locked = props.isResponding || nextSent !== null;
  const customAnswered = progress.customAnswer.trim().length > 0;
  const opened = customOpenQuestionId === activeQuestion.id;
  const customOpen =
    activeQuestion.allowCustomAnswer !== false &&
    (customAnswered || opened || options.length === 0);
  const showsSend = activeQuestion.multiSelect || customOpen;

  return (
    <div
      dir={markdownProseDirection(
        [activeQuestion.question, ...options.map((option) => option.label)].join(" "),
      )}
      role="group"
      aria-label={activeQuestion.header || "Question"}
      data-pill-request="question"
      ref={root}
      tabIndex={-1}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={(event) => {
        focused.current = event.currentTarget.contains(event.relatedTarget);
      }}
      className="flex flex-col text-sm outline-none"
    >
      <div className="max-h-[min(26rem,45dvh)] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
        <div className="flex items-start gap-3 px-2.5 pt-2 pb-1.5">
          <ChatMarkdown
            text={activeQuestion.question}
            cwd={props.cwd}
            threadRef={props.threadRef}
            className="min-w-0 flex-1 select-text font-semibold text-foreground"
          />
          {prompt.questions.length > 1 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground text-xs tabular-nums">
              {progress.questionIndex > 0 ? (
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label="Previous question"
                  disabled={locked}
                  onClick={props.onBack}
                >
                  <ChevronLeftIcon className="rtl:rotate-180" />
                </Button>
              ) : null}
              {progress.questionIndex + 1} of {prompt.questions.length}
            </span>
          ) : null}
        </div>
        {options.map((option, index) => {
          const optionValue = option.value ?? option.label;
          const selected = isOptionSelected(index, optionValue);
          return (
            <OptionRow
              // By letter, so keyboard focus stays in the card when the next question replaces this one.
              key={optionLetter(index)}
              badge={
                activeQuestion.multiSelect && selected ? (
                  <CheckIcon className="size-3.5" />
                ) : (
                  optionLetter(index)
                )
              }
              selected={selected}
              accent={accent}
              disabled={disabled}
              locked={locked}
              pressed={selected}
              onClick={() => selectOption(activeQuestion.id, optionValue)}
            >
              <span dir={textDirection(option.label)}>{option.label}</span>
              {option.description && option.description !== option.label ? (
                <span
                  className="text-muted-foreground text-xs"
                  dir={textDirection(option.description)}
                >
                  {option.description}
                </span>
              ) : null}
            </OptionRow>
          );
        })}
        {activeQuestion.allowCustomAnswer === false ? null : customOpen ? (
          <div className="flex w-full items-start gap-3 rounded-2xl bg-foreground/6 px-2.5 py-2">
            {options.length === 0 ? null : (
              <Badge selected accent={accent}>
                {optionLetter(options.length)}
              </Badge>
            )}
            <textarea
              // The user opened it by hand; a question that only takes words leaves focus alone.
              autoFocus={opened}
              rows={1}
              aria-label="Your answer"
              placeholder="Type your answer"
              value={progress.customAnswer}
              disabled={disabled}
              readOnly={locked}
              dir={textDirection(progress.customAnswer)}
              onChange={(event) => onChangeCustomAnswer(activeQuestion.id, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !customAnswered) {
                  event.preventDefault();
                  setCustomOpenQuestionId(null);
                  return;
                }
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
                  return;
                }
                event.preventDefault();
                if (progress.canAdvance && !locked) onAdvance();
              }}
              className="field-sizing-content my-1 max-h-32 min-h-5 min-w-0 flex-1 resize-none bg-transparent leading-5 outline-none placeholder:text-muted-foreground"
            />
          </div>
        ) : (
          <OptionRow
            badge={optionLetter(options.length)}
            selected={false}
            accent={accent}
            disabled={disabled}
            locked={locked}
            onClick={() => setCustomOpenQuestionId(activeQuestion.id)}
          >
            <span className="text-muted-foreground">Something else</span>
          </OptionRow>
        )}
      </div>
      {showsSend || prompt.dismissible ? (
        <div className="flex items-center justify-end gap-1 px-1 pt-1.5">
          {prompt.dismissible ? (
            <Button
              variant="ghost"
              size="compact"
              disabled={locked}
              onClick={() => props.onDismiss(prompt.requestId)}
            >
              Skip
            </Button>
          ) : null}
          {showsSend ? (
            <Button
              size="compact"
              disabled={disabled || locked || !progress.canAdvance}
              onClick={onAdvance}
            >
              {progress.isLastQuestion ? "Send" : "Next"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {prompt.responseCapability === "not_resumable" ? (
        <p className="px-2.5 pt-1 text-warning-foreground text-xs">
          This question can no longer be answered.
        </p>
      ) : null}
    </div>
  );
}

const optionLetter = (index: number) =>
  index < 26 ? String.fromCharCode(65 + index) : String(index + 1);

function Badge(props: {
  readonly selected: boolean;
  readonly accent: BotAccent | null;
  readonly children: ReactNode;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg border font-medium text-xs transition-colors duration-150",
        props.selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-foreground/12 bg-foreground/4 text-muted-foreground",
      )}
      style={props.selected ? accentStyle(props.accent) : undefined}
    >
      {props.children}
    </span>
  );
}

function OptionRow(props: {
  readonly badge: ReactNode;
  readonly selected: boolean;
  readonly accent: BotAccent | null;
  readonly disabled: boolean;
  readonly locked: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      aria-disabled={props.locked || undefined}
      disabled={props.disabled}
      onClick={props.locked ? undefined : props.onClick}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-1.5 text-start outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
        props.selected ? "bg-foreground/6" : "enabled:hover:bg-foreground/5",
      )}
    >
      <Badge selected={props.selected} accent={props.accent}>
        {props.badge}
      </Badge>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">{props.children}</span>
    </button>
  );
}
