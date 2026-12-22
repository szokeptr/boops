import type { BotAttention, BotStatus } from "@t3tools/client-runtime/state/bot-list";

import { cn } from "~/lib/utils";

const STATUS_PRESENTATION = {
  "needs-you": {
    label: "Needs you",
    className: "text-warning-foreground",
    dotClassName: "bg-warning",
  },
  working: {
    label: "Working",
    className: "text-sky-700 dark:text-sky-300/80",
    dotClassName: "bg-sky-500 dark:bg-sky-300/80",
  },
} as const;

/** The dot that flags a bot, tab, or section for the user. */
export const BOT_ATTENTION_DOT = {
  "needs-you": { label: "Needs you", className: "bg-warning" },
  unread: { label: "Unread", className: "bg-primary" },
} as const satisfies Record<BotAttention, { label: string; className: string }>;

/** Only needs-you and working get a label; callers show the last message otherwise. */
export function BotStatusLabel(props: {
  readonly status: BotStatus;
  /** Without its dot, where dots are for new messages. */
  readonly plain?: boolean;
  readonly className?: string | undefined;
}) {
  if (props.status !== "needs-you" && props.status !== "working") return null;
  const presentation = STATUS_PRESENTATION[props.status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 font-medium",
        presentation.className,
        props.className,
      )}
    >
      {props.plain ? null : (
        <span aria-hidden className={cn("size-1.5 rounded-full", presentation.dotClassName)} />
      )}
      {presentation.label}
    </span>
  );
}

/** How much waits on the user, wherever that is counted in the sidebar. */
export function WaitingCount(props: { readonly count: number; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-warning px-1.25 font-semibold text-2xs text-black tabular-nums",
        props.className,
      )}
    >
      {props.count}
    </span>
  );
}
