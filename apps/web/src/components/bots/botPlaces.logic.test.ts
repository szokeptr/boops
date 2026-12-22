import type { BotConversationTab } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { foldedConversations } from "./botPlaces.logic";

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
    expect(shown.map((tab) => tab.threadId)).toEqual(["t0", "t1", "t6"]);
    expect(foldedConversations(side.slice(0, 4), null)).toHaveLength(4);
  });
});
