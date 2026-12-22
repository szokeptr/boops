import { useAtomValue } from "@effect/atom-react";
import {
  createProgressEnvironmentAtoms,
  type ProgressEntry,
} from "@t3tools/client-runtime/state/progress";
import { AsyncResult, Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentPresentations } from "./presentation";
import { useAtomCommand } from "./use-atom-command";

const progressEnvironment = createProgressEnvironmentAtoms(connectionAtomRuntime);

const progressAtom = Atom.make((get): ReadonlyArray<ProgressEntry> =>
  [...get(environmentPresentations.presentationsAtom).keys()].flatMap((environmentId) => {
    const canAct = get(progressEnvironment.hide.permissionAtom(environmentId));
    // An older server has no such stream; it only leaves its work out.
    const snapshot = AsyncResult.getOrElse(
      get(progressEnvironment.items({ environmentId, input: {} })),
      () => null,
    );
    return (snapshot?.items ?? []).map((item) => ({ environmentId, canAct, item }));
  }),
).pipe(Atom.withLabel("mobile-progress"));

/** Work in flight on every connected environment. */
export function useProgress(): ReadonlyArray<ProgressEntry> {
  return useAtomValue(progressAtom);
}

/** Hides an item or brings it back; resolves true once the server did. */
export function useSetProgressHidden() {
  const run = useAtomCommand(progressEnvironment.hide, "Could not update the list");
  return async ({ environmentId, item }: ProgressEntry, hidden: boolean) => {
    const result = await run({ environmentId, input: { itemId: item.id, hidden } });
    return result._tag === "Success";
  };
}

/** Answers work that needs the user; resolves true once the bot has it. */
export function useAnswerProgress() {
  const run = useAtomCommand(progressEnvironment.answer, "Could not send your answer");
  return async ({ environmentId, item }: ProgressEntry, text: string) => {
    const result = await run({ environmentId, input: { itemId: item.id, text } });
    return result._tag === "Success";
  };
}
