import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveArtifactAsk } from "./artifactAsk.ts";

type Projection = NonNullable<Parameters<typeof deriveArtifactAsk>[0]["projection"]>;

const messageId = MessageId.make("message");
const projection = (
  status: string,
  items: ReadonlyArray<{ readonly runId: string; readonly text: string }> = [],
  joined?: string,
) =>
  ({
    runs: [
      { id: "earlier", userMessageId: "other", status: "completed" },
      { id: "run", userMessageId: messageId, status, completedAt: null },
      { id: "active", userMessageId: "another", status: "running" },
    ],
    visibleTurnItems: [
      ...(joined === undefined
        ? []
        : [{ item: { type: "user_message", runId: joined, messageId, status: "completed" } }]),
      ...items.map((item) => ({
        item: { ...item, type: "assistant_message", status: "completed" },
      })),
    ],
  }) as unknown as Projection;

describe("deriveArtifactAsk", () => {
  it.each([
    ["before the server has it", null, false, "sending"],
    ["behind another turn", projection("queued"), false, "queued"],
    ["while it runs", projection("running"), false, "working"],
    ["when the bot asks back", projection("running"), true, "needs-you"],
    ["when what it waits behind asks the user", projection("queued"), true, "needs-you"],
    [
      "once sent ahead into the active turn",
      projection("cancelled", [], "active"),
      false,
      "working",
    ],
    ["when taken back from the queue", projection("cancelled"), false, "stopped"],
    ["after a stop", projection("interrupted"), false, "stopped"],
    ["after a failure", projection("failed"), false, "failed"],
  ])("%s", (_, value, needsYou, phase) => {
    expect(deriveArtifactAsk({ projection: value, messageId, needsYou }).phase).toBe(phase);
  });

  it.each(["restartContinuationOfRunId", "usageLimitContinuationOfRunId"])(
    "follows the run that carries it on (%s)",
    (link) => {
      const value = projection("interrupted", [{ runId: "next", text: "All done." }]);
      const runs = [
        ...value.runs,
        {
          id: "next",
          userMessageId: "generated",
          status: "completed",
          completedAt: null,
          [link]: "run",
        },
      ] as unknown as Projection["runs"];
      expect(
        deriveArtifactAsk({ projection: { ...value, runs }, messageId, needsYou: false }),
      ).toMatchObject({ phase: "replied", text: "All done." });
    },
  );

  it("says why a message is still on this device", () => {
    const state = deriveArtifactAsk({
      projection: null,
      messageId,
      needsYou: false,
      held: "offline",
    });
    expect(state.phase).toBe("offline");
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
      runId: "run",
      completedAt: null,
      text: "Made the header smaller.",
    });
  });
});
