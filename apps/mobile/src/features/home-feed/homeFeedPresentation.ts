import { relativeTime } from "../../lib/time";

type CheckInSchedule = "off" | "morning" | "twice" | "custom";

export const CHECK_IN_SCHEDULES: ReadonlyArray<{
  readonly schedule: Exclude<CheckInSchedule, "custom">;
  readonly label: string;
  readonly times: ReadonlyArray<string>;
}> = [
  { schedule: "off", label: "Off", times: [] },
  { schedule: "morning", label: "Morning (08:00)", times: ["08:00"] },
  { schedule: "twice", label: "Morning and evening (08:00, 18:00)", times: ["08:00", "18:00"] },
];

/** The schedule every environment shares, or custom when they differ or match no preset. */
export function checkInSchedule(
  timesByEnvironment: ReadonlyArray<ReadonlyArray<string>>,
): CheckInSchedule | null {
  const [first, ...rest] = timesByEnvironment.map((times) => [...times].sort().join(","));
  if (first === undefined) return null;
  if (rest.some((times) => times !== first)) return "custom";
  return (
    CHECK_IN_SCHEDULES.find((preset) => preset.times.join(",") === first)?.schedule ?? "custom"
  );
}

// React Native's URL does not implement `hostname`.
export function linkDomain(url: string): string {
  const host = url.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0] ?? "";
  return host
    .replace(/^[^@]*@/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

/** A card's age for its byline: "now" under a minute, then "5m", "3h", "2d". */
export function feedAge(timestamp: string, nowMs: number): string {
  const age = relativeTime(timestamp, nowMs);
  return age === "<1m" ? "now" : age;
}
