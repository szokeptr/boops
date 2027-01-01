import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveArtifactAsk } from "./artifactAsk.ts";

type Projection = NonNullable<Parameters<typeof deriveArtifactAsk>[0]["projection"]>;

const messageId = MessageId.make("message");
const projection = (
  status: string,
  items: ReadonlyArray<{ readonly runId: string; readonly text: string }> = [],
) =>
  ({
    runs: [
      { id: "earlier", userMessageId: "other", status: "completed" },
      { id: "run", userMessageId: messageId, status },
    ],
    visibleTurnItems: items.map((item) => ({
      item: { ...item, type: "assistant_message", status: "completed" },
    })),
  }) as unknown as Projection;

describe("deriveArtifactAsk", () => {
  it.each([
    ["before the server has it", null, false, "sending"],
    ["behind another turn", projection("queued"), false, "queued"],
    ["while it runs", projection("running"), false, "working"],
    ["when the bot asks back", projection("running"), true, "needs-you"],
    ["when an old question waits behind it", projection("queued"), true, "queued"],
    ["after a stop", projection("interrupted"), false, "stopped"],
    ["after a failure", projection("failed"), false, "failed"],
  ])("%s", (_, value, needsYou, phase) => {
    expect(deriveArtifactAsk({ projection: value, messageId, needsYou }).phase).toBe(phase);
  });

  it("answers with the run's last words, not an earlier or a later turn's", () => {
    const value = projection("completed", [
      { runId: "earlier", text: "Good morning" },
      { runId: "run", text: "Let me look." },
      { runId: "run", text: "Made the **header** smaller." },
      { runId: "run", text: " " },
      { runId: "later", text: "Anything else?" },
    ]);
    expect(deriveArtifactAsk({ projection: value, messageId, needsYou: false })).toEqual({
      phase: "replied",
      text: "Made the header smaller.",
    });
  });
});
