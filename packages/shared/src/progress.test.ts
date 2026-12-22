import {
  type ProgressItem,
  ProgressItemId,
  ProgressKey,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { orderProgress, progressSteps, progressView } from "./progress.ts";

const local = { timeZone: DateTime.zoneMakeLocal() };
const NOON = DateTime.toEpochMillis(
  DateTime.makeZonedUnsafe("2026-12-10T12:00:00", { ...local, adjustForTimeZone: true }),
);
const at = (minutes: number) => DateTime.formatIso(DateTime.makeUnsafe(NOON + minutes * 60_000));
const clock = (ms: number) => {
  const { hour, minute } = DateTime.toParts(DateTime.makeZonedUnsafe(ms, local));
  return `${hour}:${String(minute).padStart(2, "0")}`;
};

const item = (rest: Partial<ProgressItem> = {}): ProgressItem => ({
  id: ProgressItemId.make("progress-1"),
  projectId: ProjectId.make("bot-1"),
  conversationId: null,
  choices: [],
  key: ProgressKey.make("render"),
  title: "Render the film",
  state: "working",
  note: null,
  steps: [],
  step: null,
  count: null,
  eta: null,
  firstEta: null,
  follows: null,
  startedAt: at(-40),
  activeAt: at(0),
  updatedAt: at(0),
  endedAt: null,
  ...rest,
});
const says = (rest: Partial<ProgressItem>) => {
  const { flag, facts } = progressView(item(rest), NOON, clock);
  return [flag?.label, ...facts].filter(Boolean).join(" · ");
};
const helper = { type: "thread", threadId: ThreadId.make("t") } as const;

describe("progressView", () => {
  it.each<[string, Partial<ProgressItem>, string]>([
    [
      "an amount and a guess",
      { count: { done: 12, total: 40 }, eta: at(22) },
      "12 of 40 · about 25 min left",
    ],
    [
      "a guess close by, to the minute",
      { count: { done: 30, total: 40 }, eta: at(4.2) },
      "30 of 40 · about 5 min left",
    ],
    ["a guess far out", { count: { done: 1, total: 40 }, eta: at(150) }, "1 of 40 · around 14:30"],
    ["a percent", { count: { done: 30.4, total: 100 } }, "30%"],
    [
      "steps and a promise",
      { steps: ["a", "b", "c"], step: 2, eta: at(150), firstEta: at(150) },
      "Step 2 of 3 · by 14:30",
    ],
    ["a promise that slipped", { eta: at(150), firstEta: at(60) }, "by 14:30, was 13:00"],
    ["a promise that passed", { eta: at(-30), firstEta: at(-30) }, "was due 11:30"],
    ["a guess that ran out", { eta: at(-30) }, "Started 40 min ago"],
    ["another day", { eta: at(60 * 24), firstEta: at(60 * 24) }, "by tomorrow"],
    [
      "followed work gone silent",
      { follows: helper, activeAt: at(-50) },
      "Quiet for 50 min · Started 40 min ago",
    ],
    ["the bot's own silence, much later", { activeAt: at(-50) }, "Started 40 min ago"],
    ["work nobody updates", { activeAt: at(-60 * 14) }, "No update for 14 h · Started 40 min ago"],
    [
      "what waits on the user",
      { state: "needs-you", activeAt: at(-60 * 14) },
      "Needs you · asked just now",
    ],
    ["a result", { state: "done", endedAt: at(-5) }, "Done 5 min ago"],
    ["a failure", { state: "failed", endedAt: at(-60 * 3) }, "Failed · 3 h ago"],
  ])("says %s", (_, rest, text) => {
    expect(says(rest)).toBe(text);
  });

  it("gives a clock time across midnight while it is close", () => {
    const late = NOON + 11.5 * 60 * 60_000;
    const due = at(60 * 12.5);
    const { facts } = progressView(item({ eta: due, firstEta: due }), late - 60_000, clock);
    expect(facts).toEqual(["by 0:30"]);
  });

  it("fills the ring from the count, else from the steps behind it", () => {
    const part = (rest: Partial<ProgressItem>) => progressView(item(rest), NOON, clock).part;
    expect(part({ count: { done: 10, total: 40 }, steps: ["a", "b"], step: 2 })).toBe(0.25);
    expect(part({ steps: ["a", "b"], step: 2 })).toBe(0.5);
    expect(part({})).toBeNull();
    expect(part({ state: "done" })).toBe(1);
  });
});

it("marks the step a failure stopped at", () => {
  const states = (rest: Partial<ProgressItem>) =>
    progressSteps(item({ steps: ["a", "b", "c"], step: 2, ...rest })).map((step) => step.state);
  expect(states({})).toEqual(["done", "current", "next"]);
  expect(states({ state: "failed" })).toEqual(["done", "failed", "next"]);
  expect(states({ state: "done" })).toEqual(["done", "done", "done"]);
});

it("puts what needs a look first and holds running work in the order it started", () => {
  const entry = (title: string, rest: Partial<ProgressItem>) => ({
    item: item({ title, ...rest }),
  });
  const order = orderProgress([
    entry("old result", { state: "done", endedAt: at(-90) }),
    entry("later", { startedAt: at(-10), updatedAt: at(0) }),
    entry("result", { state: "done", endedAt: at(-5) }),
    entry("earlier", { startedAt: at(-50), updatedAt: at(-50) }),
    entry("failure", { state: "failed", endedAt: at(-120) }),
    entry("question", { state: "needs-you", startedAt: at(-1) }),
  ]).map((each) => each.item.title);
  expect(order).toEqual(["question", "failure", "earlier", "later", "result", "old result"]);
});
