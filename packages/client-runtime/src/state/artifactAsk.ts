import type { MessageId, OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { messagePreview } from "@t3tools/shared/messagePreview";

import { deriveTurnWork } from "./pill.ts";

const REPLY_MAX_LENGTH = 600;

/** Where a message sent from an open artifact stands, for the line that answers it there. */
export type ArtifactAskState =
  /** Not in the conversation yet. */
  | { readonly phase: "sending" }
  /** Behind something the bot is still doing. */
  | { readonly phase: "queued" }
  | { readonly phase: "working"; readonly runId: string; readonly step: string | null }
  | { readonly phase: "needs-you" }
  /** Null when the bot finished without a word. */
  | { readonly phase: "replied"; readonly text: string | null }
  | { readonly phase: "stopped" }
  | { readonly phase: "failed" };

/** Follows one message through its run to the bot's last words in it. */
export function deriveArtifactAsk(input: {
  readonly projection: Pick<OrchestrationV2ThreadProjection, "runs" | "visibleTurnItems"> | null;
  readonly messageId: MessageId;
  /** The conversation waits for an approval or an answer. */
  readonly needsYou: boolean;
}): ArtifactAskState {
  const run = input.projection?.runs.find(
    (candidate) => candidate.userMessageId === input.messageId,
  );
  if (input.projection === null || run === undefined) return { phase: "sending" };
  const rows = input.projection.visibleTurnItems;
  switch (run.status) {
    case "queued":
      return { phase: "queued" };
    case "preparing":
    case "starting":
    case "running":
    case "waiting":
      return input.needsYou
        ? { phase: "needs-you" }
        : { phase: "working", runId: run.id, step: deriveTurnWork(rows, run.id).step };
    case "completed": {
      const reply = rows.findLast(
        ({ item }) =>
          item.runId === run.id && item.type === "assistant_message" && item.text.trim() !== "",
      )?.item;
      return {
        phase: "replied",
        text:
          reply?.type === "assistant_message" ? messagePreview(reply.text, REPLY_MAX_LENGTH) : null,
      };
    }
    case "failed":
      return { phase: "failed" };
    case "interrupted":
    case "cancelled":
    case "rolled_back":
      return { phase: "stopped" };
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
