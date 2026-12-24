import { CheckIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { textDirection } from "~/textDirection";

/** The bot's colour, which a picked option wears. */
export interface BotAccent {
  readonly background: string;
  readonly foreground: string;
}

export function accentStyle(accent: BotAccent | null): CSSProperties | undefined {
  return accent
    ? {
        backgroundColor: accent.background,
        borderColor: accent.background,
        color: accent.foreground,
      }
    : undefined;
}

/** An answered question settles into a quiet card: what was asked and what you picked. */
export function BotAnsweredQuestionCard({
  answers,
  accent,
}: {
  answers: ReadonlyArray<{
    readonly id: string;
    readonly question: string;
    readonly answer: string;
  }>;
  accent: BotAccent | null;
}) {
  return (
    <div
      role="group"
      aria-label="Answered question"
      data-bot-answered-question="true"
      data-thread-find-text="true"
      className="flex w-full max-w-5/6 flex-col gap-3 rounded-3xl border border-border/60 px-4 py-3 text-muted-foreground text-sm sm:w-fit sm:min-w-sm"
    >
      {answers.map(({ id, question, answer }) => (
        <div key={id} className="flex flex-col gap-2">
          {question ? (
            <p className="whitespace-pre-wrap" dir={textDirection(question)}>
              {question}
            </p>
          ) : null}
          {answer ? (
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-primary bg-primary text-primary-foreground opacity-60"
                style={accentStyle(accent)}
              >
                <CheckIcon className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap" dir={textDirection(answer)}>
                {answer}
              </span>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
