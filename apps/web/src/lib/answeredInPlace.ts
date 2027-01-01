import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { RunId, ScopedThreadRef } from "@t3tools/contracts";

const shown = new Set<string>();
const keyOf = (ref: ScopedThreadRef, runId: string) => `${scopedThreadKey(ref)}:${runId}`;

/** Holds the in-app notice of one turn, whose reply shows somewhere else; returns the release. */
export function answerInPlace(ref: ScopedThreadRef, runId: RunId): () => void {
  const key = keyOf(ref, runId);
  shown.add(key);
  return () => void shown.delete(key);
}

export const isAnsweredInPlace = (ref: ScopedThreadRef, runId: string | undefined): boolean =>
  runId !== undefined && shown.has(keyOf(ref, runId));
