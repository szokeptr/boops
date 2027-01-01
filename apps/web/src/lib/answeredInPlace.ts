import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

const shown = new Map<string, number>();

/** Holds a conversation's in-app notices while its reply shows somewhere else; returns the release. */
export function answerInPlace(ref: ScopedThreadRef): () => void {
  const key = scopedThreadKey(ref);
  shown.set(key, (shown.get(key) ?? 0) + 1);
  return () => {
    const left = (shown.get(key) ?? 1) - 1;
    if (left > 0) shown.set(key, left);
    else shown.delete(key);
  };
}

export const isAnsweredInPlace = (ref: ScopedThreadRef): boolean => shown.has(scopedThreadKey(ref));
