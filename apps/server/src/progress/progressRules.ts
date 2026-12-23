/** What happens to a progress item as news of its work comes in. Pure, so every rule is testable. */
import {
  isProgressOpen,
  IsoDateTime,
  PROGRESS_TOOL_NAME,
  ProgressFollows,
  ProgressItem,
  type ProgressState,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import { messagePreview } from "@t3tools/shared/messagePreview";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Work shorter than this never shows by itself: it would be gone before it was read. */
export const PROGRESS_SHOW_AFTER_MS = 2 * MINUTE_MS;
/** Bots answer most of a helper's questions within this; past it, the user is waited on. */
const QUESTION_GRACE_MS = 3 * MINUTE_MS;
/** Work Boops found by itself says "Done" only when it ran long enough to be remembered. */
const REMEMBERED_AFTER_MS = 10 * MINUTE_MS;
/** Long enough to see it end; what came of it is in the bot's conversation. */
const ENDED_SHOWN_MS = 10 * MINUTE_MS;
/** Kept off the lists for this, so a bot that goes on with the work picks the same item up. */
const ENDED_KEPT_MS = 4 * HOUR_MS;
const FAILED_SHOWN_MS = 24 * HOUR_MS;
/** An item only its bot can update goes once nobody has touched it, nor promised it, for this. */
const FORGOTTEN_AFTER_MS = 3 * 24 * HOUR_MS;
const NOTE_MAX = 240;
export const UNNAMED_WORK = "Thread on another machine";
/** Too early to tell the pace from. */
const PACE_AFTER_MS = 45_000;
const PACE_MIN_PART = 0.05;

const Question = Schema.Struct({
  id: Schema.String,
  since: IsoDateTime,
  text: Schema.optional(Schema.NullOr(Schema.String)),
});

/** How to look at work Boops cannot see: a command that prints a status, as in a status file. */
export const ProgressCheck = Schema.Struct({
  command: TrimmedNonEmptyString.check(Schema.isMaxLength(4_000)),
  everyMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_440 })),
  /** A connector's tool to call first; the command gets its result on stdin. */
  tool: Schema.optional(
    Schema.Struct({
      server: TrimmedNonEmptyString,
      name: TrimmedNonEmptyString,
      arguments: Schema.Record(Schema.String, Schema.Unknown),
    }),
  ),
});
export type ProgressCheck = typeof ProgressCheck.Type;

/** An item with what Boops needs to keep it honest, as stored. */
export const TrackedProgress = Schema.Struct({
  item: ProgressItem,
  /** Boops found the work itself; the bot has not claimed it. */
  auto: Schema.Boolean,
  hidden: Schema.Boolean,
  /** The thread the work belongs to, which hears how it ended. */
  originThreadId: ThreadId,
  /** What the followed work last waited on an answer to. */
  question: Schema.NullOr(Question),
  /** The last line read from the work, so only a new one replaces the bot's own note. */
  line: Schema.NullOr(Schema.String),
  /** News the bot has yet to be woken for. */
  wake: Schema.NullOr(
    Schema.Struct({ kind: Schema.Literals(["ended", "question"]), ref: Schema.String }),
  ),
  /** When the status file last read was written, in epoch milliseconds. */
  reportAt: Schema.NullOr(Schema.Finite),
  /** The first count seen, from which the pace is measured. */
  paceFrom: Schema.NullOr(Schema.Struct({ done: Schema.Finite, at: IsoDateTime })),
  /** How Boops looks at work it cannot see. Never sent to clients. */
  check: Schema.optional(
    Schema.Struct({
      ...ProgressCheck.fields,
      /** What it printed last, so only news changes the item. */
      last: Schema.NullOr(Schema.String),
      /** Why it fails now, if it does. */
      error: Schema.NullOr(Schema.String),
    }),
  ),
});
export type TrackedProgress = typeof TrackedProgress.Type;

/** One look at the work an item follows. */
export interface ProgressSighting {
  readonly state: "working" | "done" | "failed" | "stopped";
  readonly question?: {
    readonly id: string;
    readonly since: string;
    readonly text: string | null;
    readonly choices?: ReadonlyArray<string>;
  };
  /** What the work last said. */
  readonly line: string | null;
  readonly activeAt: string;
  /** What the work is called, for an item found before anyone named it. */
  readonly title?: string;
  /** The bot saw this ending with its own eyes, so nothing needs to wake it. */
  readonly known?: boolean;
}

/** What the bot, or a program's status file, says about an item. Absent fields stay as they are. */
export interface ProgressReport {
  readonly title?: string | undefined;
  readonly state?: ProgressState | undefined;
  readonly note?: string | undefined;
  readonly choices?: ReadonlyArray<string> | undefined;
  readonly steps?: ReadonlyArray<string> | undefined;
  readonly step?: number | undefined;
  readonly done?: number | undefined;
  readonly total?: number | undefined;
  readonly eta?: string | undefined;
}

/** Signs of life closer together than this are one, so steady work does not redraw every client. */
const ACTIVITY_STEP_MS = 5 * MINUTE_MS;

const seenActive = (last: string, at: string) =>
  Date.parse(at) - Date.parse(last) >= ACTIVITY_STEP_MS ? at : last;

export const progressNote = (text: string | null): string | null =>
  text === null ? null : (messagePreview(text)?.slice(0, NOTE_MAX) ?? null);

export const STATUS_MAX_BYTES = 4_096;
const Status = Schema.fromJsonString(
  Schema.Struct({
    state: Schema.optional(
      Schema.Literals(["working", "waiting", "needs-you", "done", "failed", "stopped"]),
    ),
    note: Schema.optional(Schema.String),
    step: Schema.optional(Schema.Int),
    done: Schema.optional(Schema.Finite),
    total: Schema.optional(Schema.Finite),
    eta: Schema.optional(Schema.String),
  }),
);
const decode = Schema.decodeUnknownOption(Status);

/** What a program says of its work, or null when that is no status, or only half of one. */
export const readStatus = (text: string): ProgressReport | null =>
  Option.match(decode(text), {
    onNone: () => null,
    onSome: ({ step, note, eta, ...rest }) => ({
      ...rest,
      ...(eta === undefined || Option.isNone(DateTime.make(eta)) ? {} : { eta }),
      ...(step === undefined || step < 1 ? {} : { step }),
      ...(note === undefined ? {} : { note: progressNote(note) ?? "" }),
    }),
  });

/** Answers that fit a button; one that does not is better typed. */
const toChoices = (labels: ReadonlyArray<string> = []) =>
  labels
    .map((label) => label.trim())
    .filter((label) => label !== "" && label.length <= 80)
    .slice(0, 6);

const end = (
  item: ProgressItem,
  state: "done" | "failed" | "stopped",
  at: string,
): ProgressItem => ({ ...item, state, choices: [], endedAt: at, updatedAt: at });

/** Waiting that the bot declared: the work's own chatter does not talk over it. */
const isHeld = (state: ProgressState) => state === "waiting" || state === "needs-you";

export function applySighting(
  tracked: TrackedProgress,
  sighting: ProgressSighting,
  now: string,
): TrackedProgress {
  if (!isProgressOpen(tracked.item.state)) return tracked;
  const title = sighting.title?.trim().slice(0, 100);
  const item =
    title && tracked.item.title === UNNAMED_WORK ? { ...tracked.item, title } : tracked.item;
  const line = progressNote(sighting.line);
  const isNews = line !== null && line !== tracked.line;
  const activeAt = seenActive(item.activeAt, sighting.activeAt);
  const wakes = item.follows?.type === "remote-thread" && sighting.known !== true;
  if (sighting.state !== "working") {
    return {
      ...tracked,
      item: { ...end(item, sighting.state, now), activeAt, note: line ?? item.note },
      question: null,
      line: line ?? tracked.line,
      wake: wakes ? { kind: "ended", ref: now } : null,
    };
  }
  // Once the user has answered, the bot gets its time again to pass that on.
  const before = tracked.question;
  const asked = sighting.question && {
    ...sighting.question,
    since:
      before?.id === sighting.question.id &&
      Date.parse(before.since) > Date.parse(sighting.question.since)
        ? before.since
        : sighting.question.since,
  };
  const overdue = asked && Date.parse(now) - Date.parse(asked.since) >= QUESTION_GRACE_MS;
  // An answered question frees the item, whoever marked it as waiting.
  const answered = tracked.question !== null && asked === undefined;
  const state = overdue ? "needs-you" : answered ? "working" : item.state;
  const note = overdue
    ? (progressNote(asked.text) ?? item.note)
    : isNews && !isHeld(state)
      ? line
      : item.note;
  const changed = state !== item.state || note !== item.note;
  return {
    ...tracked,
    item: {
      ...item,
      state,
      note,
      choices: overdue ? toChoices(asked.choices) : state === "needs-you" ? item.choices : [],
      activeAt,
      updatedAt: changed ? now : item.updatedAt,
    },
    question: asked ? { id: asked.id, since: asked.since, text: asked.text } : null,
    line: line ?? tracked.line,
    wake:
      wakes && asked && asked.id !== tracked.question?.id
        ? { kind: "question", ref: asked.id }
        : tracked.wake,
  };
}

/** The user answered this on Home. In chat, only the bot can tell what a message answers. */
export function applyAnswer(
  tracked: TrackedProgress,
  answer: string,
  now: string,
): TrackedProgress {
  const { item, question } = tracked;
  return {
    ...tracked,
    item: {
      ...item,
      state: "working",
      note: progressNote(`You said: ${answer}`),
      choices: [],
      activeAt: now,
      updatedAt: now,
    },
    question: question && { ...question, since: now },
  };
}

/** When the work ends if it keeps the pace so far, or null while that is anyone's guess. */
function paceEta(
  count: NonNullable<ProgressItem["count"]>,
  from: NonNullable<TrackedProgress["paceFrom"]>,
  now: string,
): string | null {
  const elapsed = Date.parse(now) - Date.parse(from.at);
  const made = count.done - from.done;
  const left = count.total - count.done;
  if (elapsed < PACE_AFTER_MS || left <= 0 || made / count.total < PACE_MIN_PART) return null;
  return DateTime.formatIso(DateTime.makeUnsafe(Date.parse(now) + (elapsed / made) * left));
}

export function applyReport(
  tracked: TrackedProgress,
  report: ProgressReport,
  now: string,
): TrackedProgress {
  const { item } = tracked;
  const reopened = !isProgressOpen(item.state) && isProgressOpen(report.state ?? "working");
  const state = report.state ?? (reopened ? "working" : item.state);
  // One step says nothing the title does not.
  const steps =
    report.steps === undefined || report.steps.length > 1 ? (report.steps ?? item.steps) : [];
  const step =
    steps.length === 0
      ? null
      : Math.min(report.step ?? (report.steps ? 1 : (item.step ?? 1)), steps.length);
  const total = report.total ?? item.count?.total;
  const count =
    total === undefined || !(total > 0)
      ? null
      : { done: Math.max(0, report.done ?? item.count?.done ?? 0), total };
  const recounted =
    count !== null &&
    (reopened || count.total !== item.count?.total || count.done < item.count.done);
  const paceFrom =
    count === null ? null : recounted ? { done: count.done, at: now } : tracked.paceFrom;
  const promised = report.eta ?? (item.firstEta !== null && !reopened ? item.eta : null);
  const next: ProgressItem = {
    ...item,
    title: report.title ?? item.title,
    state,
    choices:
      state === "needs-you"
        ? report.choices === undefined
          ? item.choices
          : toChoices(report.choices)
        : [],
    note: report.note === undefined ? (reopened ? null : item.note) : report.note.trim() || null,
    steps,
    step,
    count,
    eta: promised ?? (count && paceFrom ? paceEta(count, paceFrom, now) : null),
    firstEta: promised === null ? null : reopened ? promised : (item.firstEta ?? promised),
    startedAt: reopened ? now : item.startedAt,
    activeAt: now,
    updatedAt: now,
    endedAt: null,
  };
  const ended =
    state === "done" || state === "failed" || state === "stopped" ? end(next, state, now) : next;
  return {
    ...tracked,
    // Hearing of the same result again does not make it recent; another failure is news.
    item:
      state !== "failed" && state === item.state && item.endedAt !== null
        ? { ...ended, endedAt: item.endedAt }
        : ended,
    // The bot has the news once it writes about it.
    wake: null,
    question: reopened ? null : tracked.question,
    paceFrom,
    ...(reopened && tracked.check ? { check: { ...tracked.check, last: null } } : {}),
  };
}

/** One look by the item's check. */
export function applyCheck(
  tracked: TrackedProgress,
  seen: { readonly output: string; readonly report: ProgressReport },
  now: string,
): TrackedProgress {
  const { item, check } = tracked;
  if (check === undefined || !isProgressOpen(item.state)) return tracked;
  // The same answer again is no news, so it never talks over what the bot said since.
  if (seen.output === check.last) return { ...tracked, check: { ...check, error: null } };
  const state = seen.report.state ?? (isHeld(item.state) ? item.state : "working");
  const next = applyReport(tracked, { ...seen.report, state }, now);
  return {
    ...next,
    check: { ...check, last: seen.output, error: null },
    wake: !isProgressOpen(state)
      ? { kind: "ended", ref: now }
      : state === "needs-you" && item.state !== "needs-you"
        ? { kind: "question", ref: now }
        : tracked.wake,
  };
}

/** A check that works is a sign of life, however rarely it runs. */
export const applyCheckAlive = (tracked: TrackedProgress, now: string): TrackedProgress =>
  tracked.check === undefined || tracked.check.error !== null
    ? tracked
    : {
        ...tracked,
        item: { ...tracked.item, activeAt: seenActive(tracked.item.activeAt, now) },
      };

const endedMs = (item: ProgressItem) => Date.parse(item.endedAt ?? item.updatedAt);

/** Ended work nobody will look for. */
const isForgettable = ({ item, auto }: TrackedProgress) =>
  auto &&
  // A bot often messages the thread again, which picks the same item back up.
  item.follows?.type !== "remote-thread" &&
  (item.state === "stopped" ||
    (item.state === "done" && endedMs(item) - Date.parse(item.startedAt) < REMEMBERED_AFTER_MS));

/** When the item goes off the lists by itself, in epoch milliseconds; null while its work runs. */
export function progressHidesAt(tracked: TrackedProgress): number | null {
  const { item } = tracked;
  if (!isProgressOpen(item.state)) {
    if (item.state === "failed") return endedMs(item) + FAILED_SHOWN_MS;
    return endedMs(item) + (isForgettable(tracked) ? 0 : ENDED_SHOWN_MS);
  }
  if (item.follows !== null) return null;
  return (
    Math.max(Date.parse(item.activeAt), item.eta === null ? 0 : Date.parse(item.eta)) +
    FORGOTTEN_AFTER_MS
  );
}

/** When the item is deleted, in epoch milliseconds; null while that depends on its work. */
export function progressLeavesAt(tracked: TrackedProgress): number | null {
  // An ending the bot has yet to hear of stays until it has.
  if (tracked.wake !== null) return null;
  const hidesAt = progressHidesAt(tracked);
  if (hidesAt === null || isProgressOpen(tracked.item.state) || isForgettable(tracked)) {
    return hidesAt;
  }
  return Math.max(hidesAt, endedMs(tracked.item) + ENDED_KEPT_MS);
}

/**
 * Whether an item only repeats a helper's row: what a helper runs or posts is part of its job,
 * until it needs the user or outlives the helper.
 */
export function helperParts(
  all: ReadonlyArray<TrackedProgress>,
): (tracked: TrackedProgress) => boolean {
  const helpers = new Map(
    all.flatMap(({ item }) =>
      item.follows?.type === "task" && item.follows.threadId !== null
        ? [[item.follows.threadId, item] as const]
        : [],
    ),
  );
  return ({ item, originThreadId }) => {
    const helper = helpers.get(originThreadId);
    return (
      helper !== undefined &&
      helper.id !== item.id &&
      item.state !== "needs-you" &&
      // Followed for itself, with its own link; the helper that waits on it is hidden instead.
      item.follows?.type !== "remote-thread" &&
      (isProgressOpen(helper.state) ||
        (!isProgressOpen(item.state) && endedMs(item) <= endedMs(helper)))
    );
  };
}

/** What every list shows: work under way and what ended moments ago, each job once. */
export function shownProgress(
  all: ReadonlyArray<TrackedProgress>,
  nowMs: number,
): ReadonlyArray<ProgressItem> {
  const isPart = helperParts(all);
  return all.flatMap((tracked) =>
    !tracked.hidden &&
    (progressHidesAt(tracked) ?? Number.POSITIVE_INFINITY) > nowMs &&
    !isPart(tracked)
      ? [tracked.item]
      : [],
  );
}

/** What a routine hears of the list, so it notices work that is missing from it. */
export function routineProgressNote(items: ReadonlyArray<ProgressItem>): string {
  const open = items.filter((item) => isProgressOpen(item.state));
  const list = open.map((item) => `${item.key} "${item.title}"`).join(", ") || "nothing";
  return `The user follows your long work on their In progress list. On it now: ${list}. Before you end, if this run looked at work that is still going, wherever it runs: post it with ${PROGRESS_TOOL_NAME} when nothing on the list covers it, or bring its item up to date. Give it a check if a command can read where it stands, so it stays true between runs.`;
}

/** Whether a change left nothing to save. */
export const isUnchanged = (a: TrackedProgress, b: TrackedProgress) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

export const sameFollows = (a: ProgressFollows | null, b: ProgressFollows) => {
  if (a === null || a.type !== b.type) return false;
  switch (b.type) {
    case "task":
      return a.type === "task" && a.taskId === b.taskId;
    case "background":
      return a.type === "background" && a.taskId === b.taskId && a.threadId === b.threadId;
    case "thread":
      return a.type === "thread" && a.threadId === b.threadId && a.runId === b.runId;
    case "remote-thread":
      return a.type === "remote-thread" && a.threadId === b.threadId && a.server === b.server;
    case "script":
      return true;
  }
};
