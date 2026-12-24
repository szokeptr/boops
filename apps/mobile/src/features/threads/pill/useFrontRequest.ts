import { stepFrontRequest } from "@t3tools/client-runtime/state/pill";
import { useState } from "react";

/** The waiting request that is in front, by id, and how to bring another one there. */
export function useFrontRequest(waiting: ReadonlyArray<string>) {
  const [front, setFront] = useState<string | null>(null);
  const next = stepFrontRequest(front, waiting);
  if (next !== front) setFront(next);
  return [next, setFront] as const;
}
