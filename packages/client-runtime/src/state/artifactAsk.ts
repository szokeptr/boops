import type { MessageId, OrchestrationV2ThreadProjection, RunId } from "@t3tools/contracts";
import { messagePreview } from "@t3tools/shared/messagePreview";
import * as DateTime from "effect/DateTime";

import { deriveTurnWork } from "./pill.ts";

const REPLY_MAX_LENGTH = 600;

/** Where a message sent from an open artifact stands, for the line that answers it there. */
export type ArtifactAskState = {
  /** The turn that answers it, once there is one. */
  readonly runId: RunId | null;
} & (
  | {
      readonly phase:
        /** Not in the conversation yet. */
        | "sending"
        /** Waits on this device for the machine. */
        | "offline"
        /** Turned away, and back in the conversation's draft. */
        | "rejected"
        /** Behind something the bot is still doing. */
        | "queued"
        | "needs-you"
        | "stopped"
        | "failed";
    }
  | { readonly phase: "working"; readonly step: string | null }
  /** Null when the bot finished without a word. */
  | {
      readonly phase: "replied";
      readonly text: string | null;
      readonly completedAt: string | null;
    }
);

type AskProjection = Pick<OrchestrationV2ThreadProjection, "runs" | "visibleTurnItems">;

/** The run that carried a turn on after a restart or a usage limit, if any did. */
function lastContinuation(runs: AskProjection["runs"], run: AskProjection["runs"][number]) {
  let last = run;
  // Runs are in order, and only a later one continues an earlier one.
  for (const next of runs) {
    if (
      next.restartContinuationOfRunId === last.id ||
      next.usageLimitContinuationOfRunId === last.id
    ) {
      last = next;
    }
  }
  return last;
}

/** The turn a message started, or the one it joined when it was sent ahead of its place in line. */
function answeringRun({ runs, visibleTurnItems }: AskProjection, messageId: MessageId) {
  const own = runs.find((run) => run.userMessageId === messageId);
  if (own !== undefined && own.status !== "cancelled") return lastContinuation(runs, own);
  const joined = visibleTurnItems.findLast(
    ({ item }) => item.type === "user_message" && item.messageId === messageId,
  )?.item.runId;
  const run = runs.find((candidate) => candidate.id === joined) ?? own;
  return run && lastContinuation(runs, run);
}

/** Follows one message through its run to the bot's last words in it. */
export function deriveArtifactAsk(input: {
  readonly projection: AskProjection | null;
  readonly messageId: MessageId;
  /** The conversation waits for an approval or an answer. */
  readonly needsYou: boolean;
  /** What keeps a message this device still holds; null once it is on its way. */
  readonly held?: "offline" | "rejected" | null;
}): ArtifactAskState {
  const run =
    input.projection === null ? undefined : answeringRun(input.projection, input.messageId);
  if (input.projection === null || run === undefined) {
    return { phase: input.held ?? "sending", runId: null };
  }
  const rows = input.projection.visibleTurnItems;
  const runId = run.id;
  switch (run.status) {
    case "queued":
      // What it waits behind may itself wait for the user.
      return { phase: input.needsYou ? "needs-you" : "queued", runId };
    case "preparing":
    case "starting":
    case "running":
    case "waiting":
      return input.needsYou
        ? { phase: "needs-you", runId }
        : { phase: "working", runId, step: deriveTurnWork(rows, runId).step };
    case "completed": {
      const reply = rows.findLast(
        ({ item }) =>
          item.runId === runId && item.type === "assistant_message" && item.text.trim() !== "",
      )?.item;
      return {
        phase: "replied",
        runId,
        text:
          reply?.type === "assistant_message" ? messagePreview(reply.text, REPLY_MAX_LENGTH) : null,
        completedAt: run.completedAt === null ? null : DateTime.formatIso(run.completedAt),
      };
    }
    case "failed":
      return { phase: "failed", runId };
    case "interrupted":
    case "cancelled":
    case "rolled_back":
      return { phase: "stopped", runId };
  }
}

/** The line over the ask bar, in the bot's voice where it has one. */
export function artifactAskLine(
  state: ArtifactAskState,
  input: {
    readonly name: string;
    /** The step to name, once it has lasted; see `stepSettled`. */
    readonly step: string | null;
  },
): string {
  switch (state.phase) {
    case "sending":
      return "Sending…";
    case "offline":
      return `Sends once ${input.name} is reachable`;
    case "rejected":
      return "Couldn’t send. It’s back in your draft";
    case "queued":
      return `${input.name} will get to this next`;
    case "working":
      return input.step === null ? "On it…" : `${input.step}…`;
    case "needs-you":
      return `${input.name} needs an answer from you`;
    case "replied":
      return state.text ?? "Done";
    case "stopped":
      return "Stopped";
    case "failed":
      return `${input.name} couldn’t finish this`;
  }
}
