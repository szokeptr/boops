import { describe, expect, it } from "vite-plus/test";
import {
  CommandId,
  ComposerContextId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import type { QueuedThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import * as DateTime from "effect/DateTime";
import type { QueuedThreadMessage } from "../../state/thread-outbox-model";
import {
  appendAcceptedThreadMessages,
  appendPendingThreadMessages,
  createThreadFeedGrouping,
  insertQueuedRunMessages,
  isCompactionCommandFeedEntry,
  selectPendingAcknowledgedMessages,
} from "./pending-thread-feed";

const pending = (id: string): QueuedThreadMessage => ({
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make("thread"),
  messageId: MessageId.make(id),
  commandId: CommandId.make(id),
  text: id,
  attachments: [],
  createdAt: "2026-09-06T10:00:00.000Z",
});

describe("pending timeline messages", () => {
  it("keeps unchanged row identities while text streams and updates adjacent grouping", () => {
    const group = createThreadFeedGrouping();
    const [first, second, third] = appendPendingThreadMessages(
      [],
      [],
      [pending("first"), pending("second"), pending("third")],
    );
    if (first?.type !== "message" || second?.type !== "message" || third?.type !== "message") {
      throw new Error("Expected message rows");
    }
    const reply = {
      ...third,
      id: "reply",
      message: { ...third.message, role: "assistant" as const, text: "start" },
    };
    const initial = group([first, second, reply], {});
    const streamed = group(
      [first, second, { ...reply, message: { ...reply.message, text: "streamed" } }],
      {},
    );
    expect(streamed[0]).toBe(initial[0]);
    expect(streamed[1]).toBe(initial[1]);
    expect(streamed[2]).not.toBe(initial[2]);
    const appended = group([first, second, third, reply], {});
    expect(appended[0]).toBe(initial[0]);
    expect(appended[1]).not.toBe(initial[1]);
    expect(appended[1]?.messageGrouping.groupedWithNext).toBe(true);
    expect(appended[2]?.messageGrouping.groupedWithPrevious).toBe(true);
    const removed = group([first, second, reply], {});
    expect(removed[1]?.messageGrouping.groupedWithNext).toBe(false);
    const steer = {
      ...second,
      message: { ...second.message, inputIntent: "promoted_queued_to_steer" as const },
    };
    const singleSteer = group([first, steer], {});
    const steers = group(
      [{ ...first, message: { ...first.message, inputIntent: "steer" } }, steer],
      {},
    );
    expect(steers[1]?.messageGrouping.continuesSteer).toBe(true);
    expect(singleSteer[1]?.messageGrouping.continuesSteer).toBe(false);
    expect(steers[1]).not.toBe(singleSteer[1]);
    const dm = group([first, reply, { ...reply, id: "reply-2" }], { directMessage: true });
    expect(dm.map((row) => row.messageGrouping.groupedWithNext)).toEqual([false, true, false]);
    // Text from `send_to_user` is the bot talking too, so it stacks with the replies around it.
    const sent = {
      type: "sent-message" as const,
      id: "sent",
      createdAt: first.createdAt,
      runId: null,
      text: "sent",
    };
    const withSent = [first, { ...sent }, { ...reply, id: "reply-4" }];
    expect(
      group(withSent, { directMessage: true }).map(({ messageGrouping }) => [
        messageGrouping.groupedWithPrevious,
        messageGrouping.groupedWithNext,
      ]),
    ).toEqual([
      [false, false],
      [false, true],
      [true, false],
    ]);
    expect(group([{ ...sent }, reply], {})[0]?.messageGrouping.groupedWithNext).toBe(false);
    expect(group([first, reply, { ...reply, id: "reply-3" }], {})[2]?.messageGrouping).toEqual(
      expect.objectContaining({ groupedWithPrevious: false }),
    );
  });

  it("preserves setup, workflow, and compaction grouping boundaries", () => {
    const group = createThreadFeedGrouping();
    const feed = appendPendingThreadMessages([], [], [pending("first"), pending("second")]);
    expect(group(feed, {})[0]?.messageGrouping.groupedWithNext).toBe(true);
    for (const options of [{ setupAnchorIndex: 0 }, { workflowOpeningMessageId: "first" }]) {
      const rows = group(feed, options);
      expect(rows[0]?.messageGrouping.groupedWithNext).toBe(false);
      expect(rows[1]?.messageGrouping.groupedWithPrevious).toBe(false);
    }
    const compact = appendPendingThreadMessages(
      [],
      [],
      [{ ...pending("compact"), text: "/compact" }],
    )[0]!;
    expect(group([feed[0]!, compact], {})[0]?.messageGrouping.groupedWithNext).toBe(true);
    expect(
      group([feed[0]!, { ...compact, pendingMessage: undefined }], {})[0]?.messageGrouping
        .groupedWithNext,
    ).toBe(false);
  });

  it.each([false, true])(
    "keeps a queued compact command in the pending message row (attachment: %s)",
    (withAttachment) => {
      const queued = {
        ...pending("compact"),
        text: "/compact",
        attachments: withAttachment
          ? [
              {
                id: "image-1",
                type: "image" as const,
                name: "photo.png",
                mimeType: "image/png",
                sizeBytes: 3,
                fileUri: "file:///documents/photo.png",
                previewUri: "file:///documents/photo.png",
              },
            ]
          : [],
      };
      const entry = appendPendingThreadMessages([], [], [queued])[0]!;
      expect(isCompactionCommandFeedEntry(entry)).toBe(false);
      expect(entry.pendingMessage).toEqual(queued);
      if (!withAttachment) {
        expect(isCompactionCommandFeedEntry({ ...entry, pendingMessage: undefined })).toBe(true);
      }
    },
  );

  it("marks the synthetic creation prompt pending without duplicating it", () => {
    const queued = {
      ...pending("creation"),
      creation: {
        projectId: ProjectId.make("project"),
        workspaceMode: "local" as const,
        branch: "main",
        worktreePath: null,
      },
    };
    const prompt = appendPendingThreadMessages([], [], [queued])[0]!;
    const synthetic = { ...prompt, pendingMessage: undefined };
    const result = appendPendingThreadMessages([synthetic], [synthetic], [queued]);
    expect(result).toHaveLength(1);
    expect(result[0]?.pendingMessage).toEqual(queued);
    expect(result[0]?.acknowledged).toBe(false);
  });

  it("keeps a new thread's first message attachments after delivery until the server copy loads", () => {
    const video = {
      id: "video-1",
      type: "file" as const,
      name: "clip.mp4",
      mimeType: "video/mp4",
      sizeBytes: 3,
      fileUri: "file:///documents/clip.mp4",
    };
    const creation = {
      ...pending("creation"),
      attachments: [video],
      creation: {
        projectId: ProjectId.make("project"),
        workspaceMode: "worktree" as const,
        branch: "main",
        worktreePath: null,
      },
    };
    const synthetic = {
      ...appendPendingThreadMessages([], [], [creation])[0]!,
      pendingMessage: undefined,
    };
    // Delivered and caught up by sequence, but the server's copy is not projected yet.
    const result = appendAcceptedThreadMessages([synthetic], [], creation);
    expect(result).toHaveLength(1);
    expect(result[0]?.pendingMessage?.attachments).toEqual([video]);
    expect(result[0]?.acknowledged).toBe(true);
  });

  it("retains context records while a message is waiting for delivery", () => {
    const record = {
      version: 1 as const,
      kind: "mention" as const,
      contextId: ComposerContextId.make("setup-file"),
      label: "Checkout.tsx",
      path: "src/Checkout.tsx",
    };
    const context = { version: 1 as const, records: [record] };
    const text = "[Checkout.tsx](t3-context://v1/mention/setup-file)";
    const entries = appendPendingThreadMessages([], [], [{ ...pending("context"), text, context }]);
    const entry = entries[0];
    expect(entry?.type).toBe("message");
    if (entry?.type !== "message") throw new Error("Expected a pending message");
    expect(entry.message.text).toBe(text);
    expect(entry.message.context).toEqual(context);
  });

  it("keeps pending messages after newer agent activity in queue order", () => {
    const activity = {
      type: "thinking",
      runId: null,
      id: "thinking",
      createdAt: "2026-09-06T11:00:00.000Z",
    } as const;
    const entries = appendPendingThreadMessages(
      [activity],
      [],
      [pending("first"), pending("second")],
    );
    expect(entries.map((entry) => entry.id)).toEqual(["thinking", "first", "second"]);
    expect(entries[1]?.pendingMessage?.text).toBe("first");
  });

  it("reuses the message id and suppresses the pending copy when delivery appears", () => {
    const queued = pending("sent");
    const optimistic = appendPendingThreadMessages([], [], [queued])[0]!;
    const delivered = { ...optimistic, pendingMessage: undefined };
    expect(appendPendingThreadMessages([delivered], [delivered], [queued])).toEqual([delivered]);
    expect(appendPendingThreadMessages([], [delivered], [queued])).toEqual([]);
  });

  it("shows an image-only send the way the server echoes it", () => {
    const imageReference = formatComposerContextReference({
      kind: "image",
      contextId: ComposerContextId.make("photo"),
      label: "photo.jpeg",
    });
    const [row] = appendPendingThreadMessages(
      [],
      [],
      [{ ...pending("photo"), text: imageReference }],
    );
    if (row?.type !== "message") throw new Error("Expected a message row");
    expect(resolveUserMessagePresentation(row.message).text).toBe("");
  });

  it("keeps the user's queued messages where their turn will show them", () => {
    const at = DateTime.makeUnsafe("2026-09-06T10:00:00.000Z");
    const queuedRun = (id: string, message: object = {}) =>
      ({
        messageId: MessageId.make(id),
        message: {
          id: MessageId.make(id),
          threadId: ThreadId.make("thread"),
          role: "user",
          text: id,
          attachments: [],
          runId: null,
          createdBy: "user",
          creationSource: "mobile",
          createdAt: at,
          updatedAt: at,
          ...message,
        },
      }) as unknown as QueuedThreadRun;
    const rows = appendPendingThreadMessages(
      [],
      [],
      [pending("steer"), { ...pending("joins-queue"), dispatchMode: "queue" }, pending("landing")],
    );
    const runs = [
      queuedRun("queued"),
      queuedRun("landing"),
      queuedRun("wake", { createdBy: "system" }),
      queuedRun("compact", { text: "/compact" }),
      queuedRun("call", { context: { version: 1, records: [], call: { kind: "request" } } }),
    ];
    const queue = { queuedRuns: runs, queuesFollowUps: false };
    const shown = insertQueuedRunMessages(rows, [], queue);
    expect(shown.map((row) => row.id)).toEqual(["steer", "queued", "joins-queue", "landing"]);
    expect(shown[1]?.queued).toBe(true);
    // The steer keeps its status, so the queued bubbles start a group of their own.
    const grouping = createThreadFeedGrouping()(shown, { directMessage: true });
    expect(grouping.map((row) => row.messageGrouping.groupedWithNext)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    // A provider that takes nothing mid-turn queues every send behind the ones already waiting.
    expect(
      insertQueuedRunMessages(rows, [], { ...queue, queuesFollowUps: true }).map((row) => row.id),
    ).toEqual(["queued", "steer", "joins-queue", "landing"]);
    // The same row object, so streaming above it does not redraw the bubble.
    expect(insertQueuedRunMessages(rows, [], queue)[1]).toBe(shown[1]);
    expect(insertQueuedRunMessages([], [shown[1]!], queue).map((row) => row.id)).toEqual([
      "landing",
    ]);
  });

  it("stops showing an acknowledged message once the thread catches up, even when the feed hides it", () => {
    // A rolled-back or cancelled queued run keeps its message in projection.messages
    // while its user_message item leaves the visible feed.
    const echoed = pending("rolled-back");
    // A bounded projection pages an applied message out; it must not come back as pending.
    const pagedOut = { ...pending("paged-out"), sequence: 40 };
    // The message event lands before the timeline row it belongs to.
    const waiting = { ...pending("waiting"), sequence: 50 };
    const shown = selectPendingAcknowledgedMessages([echoed, pagedOut, waiting], {
      threadKey: "env:thread",
      queuedMessages: [],
      sequence: 45,
      projectedMessages: [{ id: echoed.messageId }, { id: waiting.messageId }],
    });
    expect(shown).toEqual([waiting]);
    expect(appendPendingThreadMessages([], [], shown).map((entry) => entry.id)).toEqual([
      "waiting",
    ]);
  });
});
