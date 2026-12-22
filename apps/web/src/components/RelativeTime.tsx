import { useRelativeTimeState } from "../hooks/useRelativeTimeState";

// Use a live clock because the compiler caches inline formatting on the timestamp.
export function RelativeTime(props: {
  readonly timestamp: string;
  /** "now", "5m", "2d": for bylines and rows, where "ago" says nothing new. */
  readonly compact?: boolean;
}) {
  const relative = useRelativeTimeState(props.timestamp);
  if (relative.status !== "relative") return null;
  if (props.compact) return relative.value === "just now" ? "now" : relative.value;
  return relative.suffix ? `${relative.value} ${relative.suffix}` : relative.value;
}
