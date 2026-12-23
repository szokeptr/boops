// @effect-diagnostics globalDate:off - The rows take the reader's clock as a Date.
import { MessageId, type SharedContentItem, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import {
  galleryItems,
  joinSharedContentPages,
  sharedContentRows,
  sharedRowText,
  sharedVideoLength,
} from "./sharedContent.ts";

const link = (id: string, sharedAt = "2026-12-01T10:00:00.000Z"): SharedContentItem => ({
  id,
  threadId: ThreadId.make("main"),
  messageId: MessageId.make(`message-${id}`),
  sharedAt,
  sender: { type: "bot" },
  role: "assistant",
  sizeBytes: null,
  durationMs: null,
  body: { kind: "link", url: `https://example.com/${id}`, title: null },
});
const page = (ids: ReadonlyArray<string>, nextCursor: string | null) =>
  AsyncResult.success({ items: ids.map((id) => link(id)), nextCursor });

describe("joinSharedContentPages", () => {
  it("shows something shared again once, where the newest page has it", () => {
    // "b" was on the second page until it was mentioned again and the first page refreshed.
    const list = joinSharedContentPages([page(["b", "a"], "after-a"), page(["b", "c"], null)]);
    expect(list.items.map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(list).toMatchObject({ loaded: true, nextCursor: null });
  });

  it("keeps what a new item pushed off the newest page", () => {
    // "c" ended the newest page until "new" arrived, and the second page still starts after it.
    const newest = page(["new", "a", "b"], "after-b");
    const second = page(["d", "e"], null);
    const list = joinSharedContentPages([newest, second], page(["c", "d", "e"], null));
    expect(list.items.map((item) => item.id)).toEqual(["new", "a", "b", "c", "d", "e"]);
  });

  it.each([
    ["on its way", AsyncResult.initial<never, never>(true), true, false],
    ["failed", AsyncResult.failure<never, Error>(Cause.fail(new Error("offline"))), false, true],
  ] as const)("asks for nothing more while a page is %s", (_name, second, loadingMore, failed) => {
    expect(joinSharedContentPages([page(["a"], "after-a"), second])).toMatchObject({
      items: [{ id: "a" }],
      loaded: true,
      nextCursor: null,
      loadingMore,
      failed,
    });
  });

  it("does not call a bot's shared content empty before the first page arrives", () => {
    expect(joinSharedContentPages([AsyncResult.initial(true)])).toMatchObject({
      items: [],
      loaded: false,
    });
  });
});

it("lets only older items join a viewer that is open", () => {
  const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`;
  const opened = [link("b", at(20)), link("c", at(19))];
  const latest = [link("new", at(21)), ...opened, link("d", at(18))];
  expect(galleryItems(opened, latest).map((item) => item.id)).toEqual(["b", "c", "d"]);
});

describe("sharedContentRows", () => {
  it("starts a new row at each month and after each full row", () => {
    // Midday, so the reader's time zone never moves an item to another month.
    const items = [
      link("a", "2026-12-20T12:00:00.000Z"),
      link("b", "2026-12-12T12:00:00.000Z"),
      link("c", "2026-12-03T12:00:00.000Z"),
      link("d", "2025-12-15T12:00:00.000Z"),
    ];
    const rows = sharedContentRows(items, {
      columns: 2,
      now: new Date("2026-12-23T12:00:00.000Z"),
      at: (item) => item.sharedAt,
      key: (item) => item.id,
    });
    expect(
      rows.map((row) => (row.type === "month" ? row.key : row.items.map((item) => item.id))),
    ).toEqual(["2026-12", ["a", "b"], ["c"], "2025-12", ["d"]]);
    const [thisYear, , , lastYear] = rows;
    expect(thisYear).not.toMatchObject({ title: expect.stringContaining("2026") });
    expect(lastYear).toMatchObject({ title: expect.stringContaining("2025") });
  });
});

const bot = { type: "bot" } as const;
const user = { type: "user" } as const;

it.each([
  [
    "a named link by its text",
    user,
    { kind: "link", url: "https://www.example.com/caf%C3%A9/?q=1", title: "Menu" },
    { title: "Menu", detail: "You · example.com/café/?q=1" },
  ],
  [
    "a bare link by its address",
    bot,
    { kind: "link", url: "https://github.com/org/repo/pull/12/", title: null },
    { title: "github.com/org/repo/pull/12", detail: "Scout" },
  ],
  [
    "a link whose percent encoding is broken as written",
    bot,
    { kind: "link", url: "https://example.com/100%", title: null },
    { title: "example.com/100%", detail: "Scout" },
  ],
  [
    "a file by its name, kind and size",
    user,
    {
      kind: "file",
      name: "plan.v2.pdf",
      mimeType: "application/pdf",
      source: { type: "path", path: "/bots/scout/plan.v2.pdf" },
    },
    { title: "plan.v2.pdf", detail: "You · PDF · 2 KB" },
  ],
] as const)("describes %s", (_name, sender, body, expected) => {
  expect(sharedRowText({ sender, body, sizeBytes: 2_000 }, "Scout")).toEqual(expected);
});

it.each([
  [400, "0:01"],
  [67_000, "1:07"],
  [3_725_000, "1:02:05"],
])("writes %i ms as %s", (duration, expected) => {
  expect(sharedVideoLength(duration)).toBe(expected);
});
