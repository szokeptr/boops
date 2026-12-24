import { toServerClock } from "@t3tools/client-runtime/clock";
import { pillElapsed } from "@t3tools/client-runtime/state/pill";
import type { EnvironmentId } from "@t3tools/contracts";

import { tickTextContent } from "~/lib/tickTextContent";

/** Time since `startedAt`, ticking in place without a render. */
export function PillClock(props: {
  readonly startedAt: string;
  /** Whose clock wrote `startedAt`; absent for a time this device wrote. */
  readonly environmentId?: EnvironmentId;
}) {
  const { startedAt, environmentId } = props;
  return (
    <span
      ref={tickTextContent(
        (now) =>
          pillElapsed(
            startedAt,
            environmentId === undefined ? now : toServerClock(environmentId, now),
          ),
        true,
      )}
      className="shrink-0 tabular-nums"
    />
  );
}
