import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadErrorHeadline } from "@t3tools/client-runtime/state/thread-execution";
import {
  CHATGPT_USAGE_LIMIT_CODE,
  CHATGPT_WORKSPACE_USAGE_LIMIT_CODE,
} from "@t3tools/shared/usageLimits";
import { Atom } from "effect/reactivity";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { appAtomRegistry } from "../../../state/atom-registry";
import type { PillState } from "./PillShell";

/** Failures the user has put away, by run; a run fails only once. */
const dismissedRunsAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:dismissed-run-failures"),
);

/**
 * Why the newest turn failed. A bot's chat shows its words and not its work, so without this a
 * failed turn looks like one that never answered. A usage limit has a state of its own.
 */
export function useRunFailureState(thread: EnvironmentThreadShell): PillState | null {
  const dismissed = useAtomValue(dismissedRunsAtom);
  const { runtime, latestRun } = thread;
  if (
    runtime?.status !== "failed" ||
    runtime.lastError === null ||
    runtime.lastErrorClass === "usage_limit" ||
    runtime.lastErrorCode === CHATGPT_USAGE_LIMIT_CODE ||
    runtime.lastErrorCode === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE ||
    !latestRun ||
    dismissed.has(latestRun.runId)
  ) {
    return null;
  }
  const { runId } = latestRun;
  const message = threadErrorHeadline(runtime.lastError);
  return {
    kind: "error",
    id: `run-failure:${runId}`,
    icon: (
      <SymbolView
        name="exclamationmark.circle"
        size={14}
        tintColorClassName="accent-danger-foreground"
        type="monochrome"
      />
    ),
    label: message,
    announce: true,
    card: (
      <Text selectable className="px-2 py-1.5 text-sm text-foreground">
        {message}
      </Text>
    ),
    onDismiss: () => appAtomRegistry.set(dismissedRunsAtom, new Set([...dismissed, runId])),
  };
}
