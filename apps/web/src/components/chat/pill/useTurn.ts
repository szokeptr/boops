import { toServerClock } from "@t3tools/client-runtime/clock";
import { stepSettled, stepTurnDone } from "@t3tools/client-runtime/state/pill";
import type { EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";

import { useDeadlinePassed } from "../../../hooks/useDeadline";

/** Whether this conversation's turn runs, or just ended well and for how long it ran. */
export function useTurn(
  environmentId: EnvironmentId,
  input: {
    readonly key: string;
    readonly startedAt: string | null;
    readonly completedAt: string | null;
  },
) {
  const serverClock = (deviceMs: number) => toServerClock(environmentId, deviceMs);
  const [state, setState] = useState(() =>
    stepTurnDone(null, { ...input, hidePassed: false }, Date.now, serverClock),
  );
  const hidePassed = useDeadlinePassed(state.phase === "done" ? state.hideAt : null);
  const next = stepTurnDone(state, { ...input, hidePassed }, Date.now, serverClock);
  if (next !== state) setState(next);
  return next;
}

/** The step to name; see `stepSettled`. */
export function useSettledStep(key: string, value: string | null): string | null {
  const [state, setState] = useState(() =>
    stepSettled(null, { key, value, settlePassed: false }, Date.now),
  );
  const settlePassed = useDeadlinePassed(state.settlesAt);
  const next = stepSettled(state, { key, value, settlePassed }, Date.now);
  if (next !== state) setState(next);
  return next.settled;
}
