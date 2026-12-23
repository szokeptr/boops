/** The "In progress" widget every phone can place: Boops writes its spec, so no bot has to. */
import {
  BOT_WIDGET_SPEC_VERSION,
  type BotWidget,
  type BotWidgetBlock,
  BotWidgetKey,
  type BotWidgetTone,
  isProgressOpen,
  PROGRESS_WIDGET_ID,
  type ProgressItem,
  type ProjectId,
} from "@t3tools/contracts";
import {
  isProgressFinished,
  orderProgress,
  progressStillStatus,
  progressView,
} from "@t3tools/shared/progress";

// Phones list widgets newest first and show the newest where the user picked none; this one must
// never take that place from a widget a bot made.
const LISTED_LAST = "1970-01-01T00:00:00.000Z";

// Colour is for what someone should look at; a result can wait.
const toneOf = (item: ProgressItem): BotWidgetTone =>
  item.state === "needs-you" ? "warning" : item.state === "failed" ? "negative" : "secondary";

const stack = (children: ReadonlyArray<BotWidgetBlock>, spacing = 2): BotWidgetBlock => ({
  type: "stack",
  spacing,
  children,
});

const isAlarm = (item: ProgressItem) => item.state === "needs-you" || item.state === "failed";

function row(item: ProgressItem, now: number): BotWidgetBlock {
  const { part } = progressView(item, now);
  const status = progressStillStatus(item, now).slice(0, 200);
  return stack([
    { type: "text", text: item.title, style: "headline", lines: 1 },
    isAlarm(item) || part === null
      ? { type: "text", text: status, style: "caption", tone: toneOf(item), lines: 1 }
      : { type: "progress", value: Math.round(part * 20) / 20, total: 1, label: status },
  ]);
}

const heading = (text: string, tone: BotWidgetTone = "secondary"): BotWidgetBlock => ({
  type: "text",
  text,
  style: "caption",
  tone,
  lines: 1,
});

/** One job with room to breathe: what it is, then the question, the reason or how far it is. */
function single(item: ProgressItem, more: number, now: number): BotWidgetBlock {
  const title: BotWidgetBlock = { type: "text", text: item.title, style: "headline", lines: 2 };
  const rest: ReadonlyArray<BotWidgetBlock> = [
    { type: "spacer" },
    ...(more > 0 ? [heading(`${more} more`)] : []),
  ];
  if (!isAlarm(item)) return stack([heading("In progress"), row(item, now), ...rest], 6);
  return stack(
    [
      heading(item.state === "failed" ? "Failed" : "Needs you", toneOf(item)),
      title,
      ...(item.note === null
        ? []
        : [{ type: "text", text: item.note.slice(0, 200), style: "caption", lines: 3 } as const]),
      ...rest,
    ],
    4,
  );
}

/**
 * Null while the environment has no bot. Built from clock times and rounded parts, so it changes,
 * and wakes a phone, only when the work does.
 */
export function progressWidget(
  items: ReadonlyArray<ProgressItem>,
  bots: ReadonlyArray<ProjectId>,
  now: number,
): BotWidget | null {
  // iOS redraws too rarely to show a result only while it is fresh, so results stay out.
  const shown = orderProgress(
    items.flatMap((item) => (isProgressFinished(item) ? [] : [{ item }])),
  ).map((entry) => entry.item);
  const [top] = shown;
  // Tapping it opens the conversation of whichever bot's work comes first.
  const projectId = top?.projectId ?? bots[0];
  if (projectId === undefined) return null;
  const running = shown.filter((item) => isProgressOpen(item.state)).length;
  const asking = shown.filter((item) => item.state === "needs-you").length;
  const title =
    asking > 0
      ? `${asking} ${asking === 1 ? "job needs" : "jobs need"} you`
      : running > 0
        ? `${running} in progress`
        : shown.length > 0
          ? `${shown.length} failed`
          : "Nothing in progress";
  const list = (max: number): BotWidgetBlock =>
    stack(
      [
        heading(shown.length > max ? `${title} · ${shown.length - max} more` : title),
        ...shown.slice(0, max).map((item) => row(item, now)),
        { type: "spacer" },
      ],
      8,
    );
  const part = top === undefined ? null : progressView(top, now).part;
  return {
    id: PROGRESS_WIDGET_ID,
    projectId,
    key: BotWidgetKey.make("in-progress"),
    spec: {
      v: BOT_WIDGET_SPEC_VERSION,
      title: "In progress",
      layouts: {
        small: top
          ? single(top, shown.length - 1, now)
          : stack([heading(title), { type: "spacer" }]),
        medium: list(3),
        large: list(6),
        rectangular: top ? row(top, now) : heading(title),
        circular:
          top && part !== null && !isAlarm(top)
            ? { type: "progress", value: Math.round(part * 20) / 20, total: 1, style: "ring" }
            : { type: "metric", value: running, label: asking > 0 ? "ask" : "busy" },
        inline: {
          type: "text",
          text: top ? `${top.title} · ${progressStillStatus(top, now)}`.slice(0, 200) : title,
        },
      },
    },
    dataJson: "{}",
    dataRevision: null,
    createdAt: LISTED_LAST,
    updatedAt: LISTED_LAST,
  };
}
