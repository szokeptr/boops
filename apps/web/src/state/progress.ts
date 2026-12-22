import { useAtomValue } from "@effect/atom-react";
import {
  createProgressEnvironmentAtoms,
  type ProgressEntry,
} from "@t3tools/client-runtime/state/progress";
import { AsyncResult, Atom } from "effect/reactivity";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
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
).pipe(Atom.withLabel("web-progress"));

/** Work in flight on every environment this client knows. */
export function useProgress(): ReadonlyArray<ProgressEntry> {
  return useAtomValue(progressAtom);
}

/** Hides an item, with a way to bring it back. The work itself goes on. */
export function useHideProgress() {
  const run = useAtomCommand(progressEnvironment.hide, { reportFailure: false });
  const setHidden = async ({ environmentId, item }: ProgressEntry, hidden: boolean) => {
    const result = await run({ environmentId, input: { itemId: item.id, hidden } });
    if (result._tag === "Success") return true;
    toastManager.add(stackedThreadToast({ type: "error", title: "Could not update the list" }));
    return false;
  };
  return async (entry: ProgressEntry) => {
    if (!(await setHidden(entry, true))) return;
    const id = toastManager.add({
      type: "success",
      title: "Hidden",
      actionProps: {
        children: "Undo",
        onClick: () => {
          toastManager.close(id);
          void setHidden(entry, false);
        },
      },
    });
  };
}

/** Answers work that needs the user; resolves true once the bot has it. */
export function useAnswerProgress() {
  const run = useAtomCommand(progressEnvironment.answer, { reportFailure: false });
  return async ({ environmentId, item }: ProgressEntry, text: string) => {
    const result = await run({ environmentId, input: { itemId: item.id, text } });
    if (result._tag === "Success") return true;
    toastManager.add(stackedThreadToast({ type: "error", title: "Could not send your answer" }));
    return false;
  };
}
