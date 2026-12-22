import { EnvironmentId, MessageId, ThreadId, TurnItemId } from "@t3tools/contracts";
import { withReplyCitation } from "@t3tools/shared/assistantCitations";
import { describe, expect, it } from "vite-plus/test";

import type { ChatMessage } from "../../types";
import {
  messageReplyRecord,
  type ReplyableMessage,
  splitLeadingQuotes,
  stepMessageReply,
} from "./messageReply";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };

function target(id: string, overrides: Partial<ChatMessage> = {}): ReplyableMessage {
  return {
    itemId: TurnItemId.make(`item-${id}`),
    message: {
      id: MessageId.make(id),
      role: "assistant",
      text: `**${id}** says hi`,
      runId: null,
      streaming: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      ...overrides,
    },
  };
}

describe("messageReplyRecord", () => {
  it.each([
    ["the bot's words", target("a"), { text: "a says hi" }],
    ["your own words", target("a", { role: "user" }), { text: "a says hi", role: "user" }],
    ["a message still streaming", target("a", { streaming: true }), null],
    ["a message the server does not have yet", { ...target("a"), itemId: undefined }, null],
  ])("%s", (_name, message, expected) => {
    const citation = messageReplyRecord(message, threadRef)?.citation ?? null;
    if (expected === null) expect(citation).toBeNull();
    else expect(citation).toMatchObject(expected);
  });
});

describe("stepMessageReply", () => {
  const messages = [target("a"), target("b", { role: "user" }), target("c", { streaming: true })];
  it.each([
    ["starts at the newest message", null, "older", "b"],
    ["goes back one", "b", "older", "a"],
    ["stops at the oldest", "a", "older", undefined],
    ["comes forward one", "a", "newer", "b"],
    ["past the newest is no reply", "b", "newer", null],
    ["has nowhere newer to start from", null, "newer", undefined],
  ] as const)("%s", (_name, current, direction, expected) => {
    const next = stepMessageReply(messages, current, direction);
    expect(next ? next.message.id : next).toBe(expected);
  });
});

describe("splitLeadingQuotes", () => {
  it("lifts the quote a reply opens with and leaves one placed in the text", () => {
    const { citation } = messageReplyRecord(target("a"), threadRef)!;
    const sent = withReplyCitation("Sounds good", citation);
    expect(splitLeadingQuotes(sent)).toMatchObject({ quotes: [{ citation }], text: "Sounds good" });
    const inline = `Look: ${sent}`;
    expect(splitLeadingQuotes(inline)).toEqual({ quotes: [], text: inline });
  });
});
