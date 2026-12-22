import * as DateTime from "effect/DateTime";

export type FormatClock = (epochMs: number) => string;

export const localeClock: FormatClock = (epochMs) =>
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
export function dayLabel(epochMs: number, nowMs: number): string {
  // Rounded, because a day that changes the clocks is not 24 hours long.
  const days = Math.round((midnight(epochMs) - midnight(nowMs)) / DAY_MS);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Intl.DateTimeFormat(
    [],
    days > 1 && days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" },
  ).format(epochMs);
}
