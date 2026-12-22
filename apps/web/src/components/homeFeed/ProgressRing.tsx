import { cn } from "~/lib/utils";

const RADIUS = 9.8;
const LENGTH = 2 * Math.PI * RADIUS;
// Twelve even dashes: under way, how far nobody knows.
const DASH = LENGTH / 24;

/** Filled as far as the work is; dashed when nobody knows. */
export function ProgressRing(props: { readonly part: number | null; readonly className?: string }) {
  const { part } = props;
  const ring = { cx: 11, cy: 11, r: RADIUS, fill: "none", stroke: "currentColor" } as const;
  return (
    <svg
      aria-hidden
      viewBox="0 0 22 22"
      className={cn("shrink-0 -rotate-90 text-foreground", props.className ?? "size-5.5")}
    >
      <circle
        {...ring}
        strokeOpacity={part === null ? 0.5 : 0.18}
        strokeWidth={2.4}
        strokeDasharray={part === null ? `${DASH} ${DASH}` : undefined}
      />
      {part === null ? null : (
        <circle
          {...ring}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeDasharray={`${LENGTH * part} ${LENGTH}`}
          className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
          opacity={part > 0 ? 1 : 0}
        />
      )}
    </svg>
  );
}
