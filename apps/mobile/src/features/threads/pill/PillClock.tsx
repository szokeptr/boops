import { toServerClock } from "@t3tools/client-runtime/clock";
import { pillElapsed } from "@t3tools/client-runtime/state/pill";
import type { EnvironmentId } from "@t3tools/contracts";
import { Text as SystemText } from "react-native";

import { useVisibleSecondClock } from "../use-visible-second-clock";

/** Time since `startedAt`. System figures, because DM Sans has no tabular ones and would jitter. */
export function PillClock(props: {
  readonly startedAt: string;
  /** Whose clock wrote `startedAt`; absent for a time this phone wrote. */
  readonly environmentId?: EnvironmentId;
}) {
  const nowMs = useVisibleSecondClock(true);
  const { environmentId, startedAt } = props;
  return (
    <SystemText
      className="shrink-0 text-sm text-foreground-muted"
      numberOfLines={1}
      style={{ fontVariant: ["tabular-nums"] }}
    >
      {pillElapsed(
        startedAt,
        environmentId === undefined ? nowMs : toServerClock(environmentId, nowMs),
      )}
    </SystemText>
  );
}
