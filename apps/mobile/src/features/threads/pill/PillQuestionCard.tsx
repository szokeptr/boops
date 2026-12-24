import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  type PendingUserInputAnswer,
  type PendingUserInputDraftAnswer,
  type QuestionCardView,
  resolvePendingUserInputAnswer,
  stepSentView,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId } from "@t3tools/contracts";
import { markdownProseDirection } from "@t3tools/shared/textDirection";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import {
  AppText as Text,
  AppTextInput as TextInput,
  type AppTextInputProps,
} from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { PendingUserInput } from "../../../lib/threadActivity";
import { type BotAccent, LetterBadge } from "../BotAnsweredQuestionCard";
import { proseDirectionStyle, QuestionText } from "../PendingUserInputCard";

export interface PillQuestionCardProps {
  readonly environmentId: EnvironmentId;
  readonly canOperateThread: boolean;
  readonly request: PendingUserInput;
  readonly questionIndex: number;
  readonly drafts: Record<string, PendingUserInputDraftAnswer>;
  readonly responding: boolean;
  readonly onSelectOption: (question: ThreadUserInputQuestion, value: string) => void;
  readonly onChangeCustomAnswer: (question: ThreadUserInputQuestion, text: string) => void;
  readonly onAdvance: () => void;
  readonly onBack: () => void;
  readonly onSubmit: (answers: Record<string, PendingUserInputAnswer>) => void;
  readonly onDismiss: () => void;
  /** The bot's colour, which a picked option wears. */
  readonly accent: BotAccent;
  readonly onInputFocusChange: (focused: boolean) => void;
}

/**
 * A question and its answers, for the pill's card, one question at a time. A single choice moves
 * on, and the last one sends; "Something else" opens a field for the user's own words.
 */
export function PillQuestionCard(props: PillQuestionCardProps) {
  const { accent, request } = props;
  const { questions } = request;
  const [sent, setSent] = useState<QuestionCardView | null>(null);
  const live = { drafts: props.drafts, questionIndex: props.questionIndex };
  const nextSent = stepSentView(sent, { questions, live, responding: props.responding });
  if (nextSent !== sent) setSent(nextSent);
  const { drafts, questionIndex } = nextSent ?? live;
  const question = questions[questionIndex];
  const [openedId, setOpenedId] = useState<string | null>(null);
  if (!question) return null;
  const isLast = questionIndex >= questions.length - 1;
  const answerable = request.responseCapability !== "not_resumable";
  const disabled = !props.canOperateThread || props.responding || nextSent !== null || !answerable;
  const draft = drafts[question.id];
  const written = draft?.customAnswer ?? "";
  const opened = openedId === question.id;
  const fieldOpen =
    question.allowCustomAnswer !== false &&
    (opened || written.trim() !== "" || question.options.length === 0);
  const nextDisabled = disabled || resolvePendingUserInputAnswer(question, draft) === null;
  const setDirection = markdownProseDirection(
    [question.question, ...question.options.map((option) => option.label)].join(" "),
  );
  const finishOrAdvance = (answered: Record<string, PendingUserInputDraftAnswer>) => {
    // While the field is still there: a keyboard that goes with its field leaves what follows it,
    // the composer included, floating where it was.
    if (opened || written !== "") Keyboard.dismiss();
    if (!isLast) {
      props.onAdvance();
      return;
    }
    const answers = buildPendingUserInputAnswers(questions, answered);
    if (answers) props.onSubmit(answers);
  };
  const selectOption = (value: string) => {
    props.onSelectOption(question, value);
    if (question.multiSelect) return;
    finishOrAdvance({
      ...drafts,
      [question.id]: togglePendingUserInputOptionSelection(question, draft, value),
    });
  };

  return (
    <View>
      <View className="flex-row items-start gap-2 pb-1 pl-2 pr-1 pt-1.5">
        <View className="min-w-0 flex-1">
          <QuestionText
            markdown={question.question}
            environmentId={props.environmentId}
            setDirection={setDirection}
            bold
          />
        </View>
        {questionIndex > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous question"
            hitSlop={10}
            disabled={props.responding}
            onPress={props.onBack}
            className="h-6 w-5 items-center justify-center active:opacity-60"
          >
            <SymbolView
              name="chevron.left"
              size={12}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        ) : null}
        {questions.length > 1 ? (
          <Text className="pt-0.5 font-sans text-xs tabular-nums text-foreground-muted">
            {questionIndex + 1} of {questions.length}
          </Text>
        ) : null}
        {request.dismissible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip question"
            hitSlop={10}
            disabled={props.responding}
            onPress={props.onDismiss}
            className="h-6 w-6 items-center justify-center active:opacity-60"
          >
            <SymbolView
              name="xmark"
              size={13}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        ) : null}
      </View>
      {question.options.map((option, index) => {
        const optionValue = option.value ?? option.label.trim();
        const selected = isPendingUserInputOptionSelected(question, draft, optionValue);
        const description = option.description !== option.label ? option.description : undefined;
        return (
          <OptionRow
            key={optionValue}
            letter={optionLetter(index)}
            selected={selected}
            checkbox={question.multiSelect}
            disabled={disabled}
            accent={accent}
            onPress={() => selectOption(optionValue)}
          >
            <Text
              className="font-sans text-base text-foreground"
              style={proseDirectionStyle(option.label, setDirection)}
            >
              {option.label}
            </Text>
            {description ? (
              <Text
                className="font-sans text-sm leading-5 text-foreground-muted"
                style={proseDirectionStyle(description, setDirection)}
              >
                {description}
              </Text>
            ) : null}
          </OptionRow>
        );
      })}
      {question.allowCustomAnswer === false ? null : fieldOpen ? (
        <View className="min-h-[44px] flex-row items-start gap-3 rounded-xl bg-subtle-strong px-2 py-2">
          {question.options.length === 0 ? null : (
            <LetterBadge letter={optionLetter(question.options.length)} accent={accent} />
          )}
          <AnswerInput
            // Opened by hand it takes the keyboard; a question that only takes words does not.
            autoFocus={opened}
            multiline
            submitBehavior="submit"
            returnKeyType={isLast ? "send" : "next"}
            enablesReturnKeyAutomatically
            onSubmitEditing={() => {
              if (!nextDisabled) finishOrAdvance(drafts);
            }}
            accessibilityLabel="Your answer"
            placeholder="Type your answer"
            editable={!disabled}
            value={written}
            onChangeText={(text) => props.onChangeCustomAnswer(question, text)}
            onFocusChange={(focused) => {
              props.onInputFocusChange(focused);
              if (!focused) setOpenedId(null);
            }}
            className="max-h-28 min-h-6.5 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 pb-0 pt-0.5"
          />
        </View>
      ) : (
        <OptionRow
          letter={optionLetter(question.options.length)}
          selected={false}
          checkbox={false}
          disabled={disabled}
          accent={accent}
          onPress={() => setOpenedId(question.id)}
        >
          <Text className="font-sans text-base text-foreground-muted">Something else</Text>
        </OptionRow>
      )}
      {question.multiSelect || fieldOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: nextDisabled }}
          disabled={nextDisabled}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => finishOrAdvance(drafts)}
          className={cn(
            "mr-1 mt-1.5 h-9 min-w-16 items-center justify-center self-end rounded-full px-5 active:opacity-70",
            nextDisabled && "bg-subtle-strong",
          )}
          style={nextDisabled ? undefined : { backgroundColor: accent.background }}
        >
          <Text
            className={cn("font-t3-medium text-sm", nextDisabled && "text-foreground-muted")}
            style={nextDisabled ? undefined : { color: accent.foreground }}
          >
            {isLast ? "Send" : "Next"}
          </Text>
        </Pressable>
      ) : null}
      {props.canOperateThread && answerable ? null : (
        <Text className="px-2 pt-1 text-xs text-foreground-muted">
          {answerable
            ? "This connection cannot answer questions."
            : "This question can no longer be answered."}
        </Text>
      )}
    </View>
  );
}

/** A field that also reports losing focus when it unmounts, which never emits a blur. */
function AnswerInput({
  onFocusChange,
  ...input
}: AppTextInputProps & { readonly onFocusChange: (focused: boolean) => void }) {
  const focused = useRef(false);
  const change = (next: boolean) => {
    focused.current = next;
    onFocusChange(next);
  };
  const release = useEffectEvent(() => {
    if (focused.current) change(false);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives the keyboard's room back on unmount
  useEffect(() => () => release(), []);
  return <TextInput {...input} onFocus={() => change(true)} onBlur={() => change(false)} />;
}

const optionLetter = (index: number) =>
  index < 26 ? String.fromCharCode(65 + index) : String(index + 1);

function OptionRow(props: {
  readonly letter: string;
  readonly selected: boolean;
  readonly checkbox: boolean;
  readonly disabled: boolean;
  readonly accent: BotAccent;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole={props.checkbox ? "checkbox" : "button"}
      accessibilityState={{
        disabled: props.disabled,
        ...(props.checkbox ? { checked: props.selected } : { selected: props.selected }),
      }}
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn(
        "min-h-[44px] w-full flex-row items-start gap-3 rounded-xl px-2 py-2",
        props.selected ? "bg-subtle-strong" : "active:bg-subtle",
      )}
    >
      <LetterBadge letter={props.letter} accent={props.selected ? props.accent : null}>
        {props.checkbox && props.selected ? (
          <SymbolView name="checkmark" size={11} tintColor={props.accent.foreground} />
        ) : null}
      </LetterBadge>
      <View className="min-w-0 flex-1 gap-0.5 pt-0.5">{props.children}</View>
    </Pressable>
  );
}
