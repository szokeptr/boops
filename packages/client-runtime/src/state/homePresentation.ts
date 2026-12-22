import * as DateTime from "effect/DateTime";

// How Home says things, the same on the phone and the desktop.

type FormatClock = (epochMs: number) => string;

const localeClock: FormatClock = (epochMs) =>
  new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(epochMs);

const DAY_MS = 24 * 60 * 60_000;

const midnight = (epochMs: number) =>
  DateTime.toEpochMillis(
    DateTime.startOf(
      DateTime.makeZonedUnsafe(epochMs, { timeZone: DateTime.zoneMakeLocal() }),
      "day",
    ),
  );

/** A day as said from today: "Today", "Tomorrow", a weekday this week, else the date. */
function dayLabel(epochMs: number, nowMs: number): string {
  // Rounded, because a day that changes the clocks is not 24 hours long.
  const days = Math.round((midnight(epochMs) - midnight(nowMs)) / DAY_MS);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Intl.DateTimeFormat(
    [],
    days > 1 && days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" },
  ).format(epochMs);
}

/** When a task is due: "Overdue", or its day and time. An event that has begun is on "Now". */
export function taskTimeLabel(
  task: { readonly type: string; readonly at: string; readonly endsAt?: string | undefined },
  nowMs: number,
  clockTime: FormatClock = localeClock,
): string {
  const at = Date.parse(task.at);
  if (at <= nowMs) return task.type === "event" ? "Now" : "Overdue";
  const ends = task.endsAt === undefined ? "" : ` – ${clockTime(Date.parse(task.endsAt))}`;
  return `${dayLabel(at, nowMs)} ${clockTime(at)}${ends}`;
}

/** The next check-in as the end of a sentence: "at 18:00" or "tomorrow at 08:00". */
export function nextCheckInLabel(
  at: string,
  nowMs: number,
  clockTime: FormatClock = localeClock,
): string {
  const time = Date.parse(at);
  const day = dayLabel(time, nowMs);
  return day === "Today" ? `at ${clockTime(time)}` : `${day.toLowerCase()} at ${clockTime(time)}`;
}

/** Names in a sentence; past two, the rest become a count. */
export function workingLabel(names: ReadonlyArray<string>): string | null {
  const [first, second] = names;
  if (first === undefined) return null;
  if (second === undefined) return `${first} is working`;
  return names.length === 2
    ? `${first} and ${second} are working`
    : `${first} and ${names.length - 1} more are working`;
}

/** Home's title: how many bots wait on the user, by name when it is one. */
export function homeHeadline(waiting: ReadonlyArray<string>): string {
  const [only] = waiting;
  if (only === undefined) return "All caught up";
  return waiting.length === 1 ? `${only} needs you` : `${waiting.length} need you`;
}
