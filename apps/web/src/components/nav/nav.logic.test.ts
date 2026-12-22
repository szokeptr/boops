import type { BotConversationTab } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { foldedConversations, standing } from "./nav.logic";

const rows = ["a", "b", "c", "d", "e", "f"].map((key) => ({ key, unread: key === "e" }));

describe("standing", () => {
  const now = { openKey: null, waits: () => false, stood: new Set<string>() };

  it("keeps the open bot, then questions, then new messages, over the user's order", () => {
    const waits = (key: string) => key === "d";
    expect([...standing(rows, 1, { ...now, openKey: "f", waits })]).toEqual(["f"]);
    expect(new Set(standing(rows, 3, { ...now, openKey: "f", waits }))).toEqual(
      new Set(["f", "d", "e"]),
    );
  });

  it("does not reshuffle when the open bot closes or its message is read", () => {
    const read = rows.map((row) => ({ ...row, unread: false }));
    const before = standing(rows, 3, { ...now, openKey: "f" });
    expect(before).toEqual(new Set(["f", "e", "a"]));
    expect(standing(read, 3, { ...now, stood: before })).toEqual(before);
  });
});

describe("foldedConversations", () => {
  const side = Array.from({ length: 7 }, (_, index): BotConversationTab => ({
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make(`t${index}`),
    title: `Conversation ${index}`,
    status: "idle",
    unread: index === 1,
    lastActivityAt: `2026-12-2${index}T10:00:00.000Z`,
    preview: null,
    main: false,
  }));

  it("shows the open and new ones with the latest, without moving any", () => {
    const shown = foldedConversations(side, ThreadId.make("t0"));
    expect(shown.map((tab) => tab.threadId)).toEqual(["t0", "t1", "t5", "t6"]);
    expect(foldedConversations(side.slice(0, 5), null)).toHaveLength(5);
  });
});
