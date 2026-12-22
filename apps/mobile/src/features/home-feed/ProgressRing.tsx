import { StyleSheet } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

const RADIUS = 9.2;
const LENGTH = 2 * Math.PI * RADIUS;
// Twelve even dashes: under way, how far nobody knows.
const DASH = LENGTH / 24;

/** Filled as far as the work is; dashed when nobody knows. */
export function ProgressRing(props: { readonly part: number | null; readonly size: number }) {
  const { part, size } = props;
  const color = StyleSheet.flatten(useResolveClassNames("text-foreground"))?.color;
  const ring = {
    cx: 12,
    cy: 12,
    r: RADIUS,
    fill: "none",
    stroke: typeof color === "string" ? color : "#888",
    strokeWidth: 2.4,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle
        {...ring}
        strokeOpacity={part === null ? 0.5 : 0.16}
        {...(part === null ? { strokeDasharray: [DASH, DASH] } : {})}
      />
      {part !== null && part > 0 ? (
        <Circle
          {...ring}
          strokeLinecap="round"
          strokeDasharray={[LENGTH * part, LENGTH]}
          transform="rotate(-90 12 12)"
        />
      ) : null}
    </Svg>
  );
}
