import type { ReactNode } from "react";
import { View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

/** The bot's colour, which a picked option wears. */
export interface BotAccent {
  readonly background: string;
  readonly foreground: string;
}

export function LetterBadge(props: {
  readonly letter: string;
  readonly accent: BotAccent | null;
  /** An answered pick steps back so it never outshouts the bot's reply. */
  readonly muted?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <View
      className={cn(
        "size-6.5 items-center justify-center rounded-lg",
        props.accent ? null : "border border-foreground/30 bg-foreground/10",
      )}
      style={
        props.accent
          ? { backgroundColor: props.accent.background, opacity: props.muted ? 0.6 : 1 }
          : undefined
      }
    >
      {props.children ?? (
        <Text
          className={cn("font-t3-bold text-xs", props.accent ? null : "text-foreground")}
          style={props.accent ? { color: props.accent.foreground } : undefined}
        >
          {props.letter}
        </Text>
      )}
    </View>
  );
}

/** An answered question settles into a quiet card: what was asked and what you picked. */
export function BotAnsweredQuestionCard(props: {
  readonly answers: ReadonlyArray<{
    readonly id: string;
    readonly question: string;
    readonly answer: string;
  }>;
  readonly accent: BotAccent;
}) {
  return (
    <View
      accessible
      accessibilityLabel={props.answers
        .map(({ question, answer }) => `${question} ${answer}`.trim())
        .join(". ")}
      className="mb-5 w-[85%] gap-3 self-start rounded-[22px] border border-foreground/10 bg-user-bubble px-4 py-3.5"
    >
      {props.answers.map(({ id, question, answer }) => (
        <View key={id} className="gap-2.5">
          {question ? (
            <Text className="font-sans text-base leading-snug text-foreground-muted">
              {question}
            </Text>
          ) : null}
          {answer ? (
            <View className="flex-row items-center gap-3">
              <LetterBadge letter="" accent={props.accent} muted>
                <SymbolView name="checkmark" size={11} tintColor={props.accent.foreground} />
              </LetterBadge>
              <Text className="min-w-0 flex-1 font-sans text-base text-foreground-muted">
                {answer}
              </Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}
