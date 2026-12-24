import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts";
import { dayLabel, localeClock } from "@t3tools/shared/clockLabels";
import {
  CHATGPT_USAGE_LIMIT_CODE,
  CHATGPT_WORKSPACE_USAGE_LIMIT_CODE,
} from "@t3tools/shared/usageLimits";
import { useState } from "react";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { useDeadlinePassed, useNowMinuteMs } from "../../../lib/clock";
import { threadEnvironment } from "../../../state/threads";
import { useAtomCommand } from "../../../state/use-atom-command";
import { ChatGptUsageLimitNotice } from "../ChatGptUsageLimitNotice";
import type { PillState } from "./PillShell";

/** A run stopped by a usage limit: when it resets, and whether to resume or snooze until then. */
export function useUsageLimitState(
  thread: EnvironmentThreadShell,
  environmentId: EnvironmentId,
): PillState | null {
  const updateMetadata = useAtomCommand(threadEnvironment.updateMetadata, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const now = useNowMinuteMs();
  const resetAt = thread.runtime?.usageLimitResetAt ?? null;
  const resetMs = resetAt === null ? null : Date.parse(resetAt);
  const resetPassed = useDeadlinePassed(resetMs);
  const runId = thread.latestRun?.runId;
  const code = thread.runtime?.lastErrorCode;
  const workspaceLimit = code === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE;
  const chatGptLimit = workspaceLimit || code === CHATGPT_USAGE_LIMIT_CODE;
  if (
    thread.runtime?.status !== "failed" ||
    (thread.runtime.lastErrorClass !== "usage_limit" && !chatGptLimit) ||
    !runId
  ) {
    return null;
  }
  const recovery = thread.limitRecovery;
  const mine = recovery?.runId === runId && recovery.resetAt === resetAt;
  const scheduled = mine && recovery.autoResume;
  const snoozed =
    mine &&
    recovery.snooze === true &&
    thread.snoozedUntil !== null &&
    resetMs !== null &&
    Date.parse(thread.snoozedUntil) === resetMs;
  const canSchedule =
    resetMs !== null && resetMs > Date.parse(thread.latestRun?.completedAt ?? thread.updatedAt);
  const change = async (update: { autoResume: boolean } | { snooze: boolean }) => {
    if (resetAt === null || pending) return;
    setPending(true);
    const result = await updateMetadata({
      environmentId,
      input: { threadId: thread.id, limitRecovery: { runId, resetAt, ...update } },
    });
    setPending(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        "Could not change what happens at the reset",
        cause instanceof Error ? cause.message : undefined,
      );
    }
  };
  const day = resetMs === null ? null : dayLabel(resetMs, now);
  const when =
    resetMs === null ? null : `${day === "Today" ? "" : `${day} `}${localeClock(resetMs)}`;
  return {
    kind: "limit",
    id: `limit:${runId}`,
    icon: <SymbolView name="timer" size={15} tintColorClassName="accent-warning-foreground" />,
    label: chatGptLimit ? "ChatGPT usage limit reached" : "Usage limit reached",
    announce: true,
    detail:
      when === null
        ? "Try again later"
        : `${scheduled ? "Resumes" : resetPassed ? "Reset" : "Resets"} ${when}`,
    card:
      canSchedule || chatGptLimit ? (
        <View className="gap-2 p-1.5">
          {canSchedule ? (
            <>
              <Button
                label={
                  scheduled ? "Cancel auto-resume" : resetPassed ? "Resume now" : "Resume at reset"
                }
                size="compact"
                fullWidth
                tone={scheduled ? "secondary" : "contrast"}
                disabled={pending}
                onPress={() => void change({ autoResume: !scheduled })}
              />
              <Button
                label={snoozed ? "Wake now" : "Snooze until reset"}
                size="compact"
                fullWidth
                tone="secondary"
                disabled={pending || (!snoozed && resetPassed)}
                onPress={() => void change({ snooze: !snoozed })}
              />
            </>
          ) : null}
          {chatGptLimit ? <ChatGptUsageLimitNotice workspaceLimit={workspaceLimit} /> : null}
        </View>
      ) : undefined,
  };
}
