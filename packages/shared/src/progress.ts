/** How work in flight reads: the same words on the phone, the desktop, the widget and to the bot. */
import { isProgressOpen, type ProgressItem } from "@t3tools/contracts";

import { dayLabel, localeClock, type FormatClock } from "./clockLabels.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Followed work can sit in one long command; past this, its silence is worth knowing. */
const QUIET_AFTER_MS = 15 * MINUTE_MS;
/** Work only the bot can report on: a heartbeat should have come by within this. */
const NO_UPDATE_AFTER_MS = 12 * HOUR_MS;
const SLIP_WORTH_SAYING_MS = 15 * MINUTE_MS;

export type ProgressFlagTone = "attention" | "danger" | "muted";

export interface ProgressView {
  /** Filled part of the ring, 0 to 1; null when nobody knows. */
  readonly part: number | null;
  /** Under way and showing signs of life; anything else is drawn quieter. */
  readonly moving: boolean;
  /** What sets the item apart from work going to plan. */
  readonly flag: { readonly label: string; readonly tone: ProgressFlagTone } | null;
  /** Where it stands and when it will be done, most telling first. */
  readonly facts: ReadonlyArray<string>;
}

/** "25 min", "3 h", "2 days". */
function durationLabel(ms: number): string {
  if (ms < MINUTE_MS) return "1 min";
  if (ms < 1.5 * HOUR_MS) return `${Math.round(ms / MINUTE_MS)} min`;
  if (ms < DAY_MS) return `${Math.round(ms / HOUR_MS)} h`;
  const days = Math.round(ms / DAY_MS);
  return days === 1 ? "1 day" : `${days} days`;
}

/** A time as the end of "by …" or "due …": a clock time while it is close, else the day. */
function momentLabel(at: number, now: number, clockTime: FormatClock): string {
  // Just past midnight is not "tomorrow" to someone up at eleven.
  if (Math.abs(at - now) < 12 * HOUR_MS) return clockTime(at);
  const day = dayLabel(at, now);
  if (day === "Today") return clockTime(at);
  return day === "Tomorrow" ? "tomorrow" : day;
}

function etaLabel(item: ProgressItem, now: number, clockTime: FormatClock): string | null {
  if (item.eta === null) return null;
  const eta = Date.parse(item.eta);
  const left = eta - now;
  // Only a promise can be late; a guess that ran out says nothing.
  if (left <= 0) return item.firstEta && `was due ${momentLabel(eta, now, clockTime)}`;
  const first = item.firstEta === null ? eta : Date.parse(item.firstEta);
  if (eta - first > SLIP_WORTH_SAYING_MS) {
    const [next, before] = [eta, first].map((at) => momentLabel(at, now, clockTime));
    if (next !== before) return `by ${next}, was ${before}`;
  }
  if (left > HOUR_MS) {
    return `${item.firstEta === null ? "around" : "by"} ${momentLabel(eta, now, clockTime)}`;
  }
  // Rounded up, coarser further out: nobody can promise the minute, and early beats late.
  const unit = left > 15 * MINUTE_MS ? 5 : 1;
  return `about ${Math.ceil(left / (unit * MINUTE_MS)) * unit} min left`;
}

function amountLabel(count: NonNullable<ProgressItem["count"]>): string {
  return count.total === 100 ? `${Math.round(count.done)}%` : `${count.done} of ${count.total}`;
}

function partOf(item: ProgressItem): number | null {
  if (item.state === "done") return 1;
  const clamp = (part: number) => Math.min(1, Math.max(0, part));
  if (item.count !== null && item.count.total > 0) return clamp(item.count.done / item.count.total);
  return item.steps.length > 0 && item.step !== null
    ? clamp((item.step - 1) / item.steps.length)
    : null;
}

/** How long nothing has been heard of it, once that is long enough to matter. */
export function progressSilenceMs(item: ProgressItem, now: number): number | null {
  if (item.state !== "working" && !(item.state === "waiting" && item.follows === null)) return null;
  const silent = now - Date.parse(item.activeAt);
  return silent > (item.follows === null ? NO_UPDATE_AFTER_MS : QUIET_AFTER_MS) ? silent : null;
}

function flagOf(item: ProgressItem, now: number): ProgressView["flag"] {
  if (item.state === "needs-you") return { label: "Needs you", tone: "attention" };
  if (item.state === "failed") return { label: "Failed", tone: "danger" };
  if (item.state === "stopped") return { label: "Stopped", tone: "muted" };
  const silence = progressSilenceMs(item, now);
  if (silence !== null) {
    const label = item.follows === null ? "No update for" : "Quiet for";
    return { label: `${label} ${durationLabel(silence)}`, tone: "muted" };
  }
  return item.state === "waiting" ? { label: "Waiting", tone: "muted" } : null;
}

export function progressView(
  item: ProgressItem,
  now: number,
  clockTime: FormatClock = localeClock,
): ProgressView {
  const part = partOf(item);
  const flag = flagOf(item, now);
  if (!isProgressOpen(item.state)) {
    const age = now - endedMs(item);
    const when = age < MINUTE_MS ? "just now" : `${durationLabel(age)} ago`;
    return { part, moving: false, flag, facts: [item.state === "done" ? `Done ${when}` : when] };
  }
  if (item.state === "needs-you") {
    const asked = now - Date.parse(item.updatedAt);
    const when = asked < MINUTE_MS ? "just now" : `${durationLabel(asked)} ago`;
    return { part, moving: false, flag, facts: [`asked ${when}`] };
  }
  const eta = etaLabel(item, now, clockTime);
  const facts = [
    item.count === null ? null : amountLabel(item.count),
    item.steps.length === 0 || item.step === null
      ? null
      : `Step ${Math.min(item.step, item.steps.length)} of ${item.steps.length}`,
    eta,
  ].filter((fact) => fact !== null);
  return {
    part,
    moving: item.state === "working" && progressSilenceMs(item, now) === null,
    flag,
    // With nothing else to go on, how long it has run says it is under way.
    facts:
      facts.length > 0 ? facts : [`Started ${durationLabel(now - Date.parse(item.startedAt))} ago`],
  };
}

/**
 * The status for a picture nobody redraws, such as a widget: clock times that stay true, not how
 * long is left. What stopped says why.
 */
export function progressStillStatus(
  item: ProgressItem,
  now: number,
  clockTime: FormatClock = localeClock,
): string {
  if (item.state === "done") return `Done ${momentLabel(endedMs(item), now, clockTime)}`;
  if (item.state === "needs-you" || item.state === "failed") {
    return [item.state === "failed" ? "Failed" : "Needs you", item.note]
      .filter(Boolean)
      .join(" · ");
  }
  const { flag } = progressView(item, now, clockTime);
  const silent = progressSilenceMs(item, now) !== null;
  const eta = item.eta === null ? null : Date.parse(item.eta);
  return [
    silent ? `Quiet since ${momentLabel(Date.parse(item.activeAt), now, clockTime)}` : flag?.label,
    item.count === null ? null : amountLabel(item.count),
    item.steps.length === 0 || item.step === null
      ? null
      : `Step ${item.step} of ${item.steps.length}`,
    eta !== null && eta > now ? `by ${momentLabel(eta, now, clockTime)}` : null,
    silent || item.count !== null || item.step !== null || (eta !== null && eta > now)
      ? null
      : `since ${momentLabel(Date.parse(item.startedAt), now, clockTime)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export type ProgressStepState = "done" | "current" | "failed" | "next";

/** Each step's state, read from the current one. */
export function progressSteps(
  item: ProgressItem,
): ReadonlyArray<{ readonly label: string; readonly state: ProgressStepState }> {
  const current = item.state === "done" ? item.steps.length + 1 : (item.step ?? 1);
  return item.steps.map((label, index) => ({
    label,
    state:
      index + 1 < current
        ? "done"
        : index + 1 > current
          ? "next"
          : item.state === "failed"
            ? "failed"
            : "current",
  }));
}

/** Over with nothing left to look at, unlike a failure. */
export const isProgressFinished = ({ state }: Pick<ProgressItem, "state">) =>
  state === "done" || state === "stopped";

const endedMs = (item: ProgressItem) => Date.parse(item.endedAt ?? item.updatedAt);

const rank = (item: ProgressItem) =>
  item.state === "needs-you" ? 0 : item.state === "failed" ? 1 : isProgressOpen(item.state) ? 2 : 3;

/**
 * What needs a look first, then open work in the order it started, so rows hold still while it
 * runs, then what just ended.
 */
export function orderProgress<T extends { readonly item: ProgressItem }>(
  entries: ReadonlyArray<T>,
): ReadonlyArray<T> {
  return [...entries].sort(
    ({ item: a }, { item: b }) =>
      rank(a) - rank(b) ||
      (isProgressOpen(a.state)
        ? Date.parse(a.startedAt) - Date.parse(b.startedAt)
        : endedMs(b) - endedMs(a)),
  );
}
