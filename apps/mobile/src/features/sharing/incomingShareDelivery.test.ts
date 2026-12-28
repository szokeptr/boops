import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { IncomingShareDraft } from "./incoming-share-model";
import { planIncomingShareDelivery } from "./incomingShareDelivery";

const environmentId = EnvironmentId.make("env-1");
const projectId = ProjectId.make("project-1");

const document = {
  id: "file-1",
  type: "file",
  name: "report.pdf",
  mimeType: "application/pdf",
  sizeBytes: 2_000,
  fileUri: "file:///documents/report.pdf",
} as const;

function share(extra: Partial<IncomingShareDraft> = {}) {
  return {
    schemaVersion: 1,
    id: "share-1",
    createdAt: "2026-12-28T10:00:00.000Z",
    recipient: {
      id: "handoff-1",
      environmentId,
      projectId,
      threadId: "thread-written",
      botName: "Scout",
      note: "Read this",
    },
    text: "Read this",
    attachments: [document],
    warnings: [],
    ...extra,
  } as const;
}

type State = Parameters<typeof planIncomingShareDelivery>[1];

const state = (extra: Partial<State> = {}): State => ({
  bots: [{ environmentId, projectId, mainThreadId: ThreadId.make("thread-live") }],
  environments: new Map([[environmentId, { label: "Studio", connected: true }]]),
  maxFileBytes: () => 10_000,
  ...extra,
});

describe("planIncomingShareDelivery", () => {
  it("sends to the picked bot's live conversation, with ids that survive a retry", () => {
    const plan = planIncomingShareDelivery(share(), state());
    expect(plan).toMatchObject({
      _tag: "send",
      notice: null,
      warnings: [],
      message: { threadId: "thread-live", text: "Read this", attachments: [document] },
    });
    expect(planIncomingShareDelivery(share(), state())).toEqual(plan);
  });

  it("queues files for an offline machine whose limits are unknown", () => {
    const plan = planIncomingShareDelivery(
      share(),
      state({
        environments: new Map([[environmentId, { label: "Studio", connected: false }]]),
        maxFileBytes: () => undefined,
      }),
    );
    expect(plan).toMatchObject({ _tag: "send", message: { attachments: [document] } });
    expect(plan._tag === "send" && plan.notice).toContain("Studio is offline");
  });

  it.each([
    ["its machine is unpaired", "bot-gone", share(), state({ environments: new Map() })],
    ["the bot is archived or deleted", "bot-gone", share(), state({ bots: [] })],
    [
      "the server takes none of the files",
      "nothing-to-send",
      share(),
      state({ maxFileBytes: () => null }),
    ],
    [
      "only the note is left of what was shared",
      "nothing-to-send",
      share({ attachments: [], warnings: ["'clip.mov' is too large."] }),
      state(),
    ],
  ])("asks which bot when %s", (_case, reason, addressed, current) => {
    expect(planIncomingShareDelivery(addressed, current)).toEqual({ _tag: "ask", reason });
  });
});
