import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadStructureVisibleTurnItem } from "./models.ts";
import {
  arrangePill,
  arrangeRequests,
  deriveTurnWork,
  PILL_DONE_MIN_TURN_MS,
  pillElapsed,
  type PillKind,
  type SettledState,
  stepDraftQuestion,
  stepFrontRequest,
  stepSettled,
  stepTurnDone,
  type TurnDoneState,
  turnItemStep,
} from "./pill.ts";

const item = (fields: Record<string, unknown>) =>
  ({
    status: "running",
    runId: "run",
    title: null,
    ...fields,
  }) as unknown as OrchestrationV2TurnItem;
const rows = (...items: ReadonlyArray<OrchestrationV2TurnItem>) =>
  items.map((entry) => ({ item: entry }) as unknown as ThreadStructureVisibleTurnItem);

describe("arrangePill", () => {
  const kinds = (...list: ReadonlyArray<PillKind | null>) => {
    const { face, behind } = arrangePill(list.map((kind) => (kind === null ? null : { kind })));
    return [face?.kind ?? null, ...behind.map(({ kind }) => kind)];
  };

  it("gives the pill to what presses most and keeps the rest behind it", () => {
    expect(kinds(null)).toEqual([null]);
    expect(kinds("progress", "working", null, "approval")).toEqual([
      "approval",
      "working",
      "progress",
    ]);
    // Nothing can be answered while the machine is away, and speaking always shows.
    expect(kinds("approval", "connection", "voice")).toEqual(["voice", "connection", "approval"]);
    expect(kinds("goal", "done", "limit")).toEqual(["limit", "done", "goal"]);
  });

  it("keeps the given order within one kind", () => {
    const first = { kind: "notice" as const, id: 1 };
    const second = { kind: "notice" as const, id: 2 };
    expect(arrangePill([first, second])).toEqual({ face: first, behind: [second] });
  });
});

describe("turnItemStep", () => {
  it.each([
    [{ type: "reasoning" }, "Thinking"],
    [{ type: "assistant_message" }, "Writing"],
    [{ type: "command_execution", input: "cd app && npm run test:charts" }, "Running npm"],
    [{ type: "file_change", fileName: "/work/src/Chart.tsx" }, "Editing Chart.tsx"],
    [{ type: "web_search" }, "Searching the web"],
    [{ type: "subagent", title: "Photo cleanup" }, "Waiting for Photo cleanup"],
    [
      { type: "dynamic_tool", toolName: "mcp__shop__get_cart", title: "Get Typical Order" },
      "Get typical order",
    ],
    [{ type: "dynamic_tool", toolName: "x", title: "COMPOSIO GET TOOLS" }, "Composio get tools"],
    [
      { type: "dynamic_tool", toolName: "Read", title: "Read /home/me/PERSONA.md" },
      "Reading PERSONA.md",
    ],
    [{ type: "dynamic_tool", toolName: "ToolSearch" }, null],
    [{ type: "approval_request" }, null],
  ])("%o reads as %s", (fields, step) => {
    expect(turnItemStep(item(fields))).toBe(step);
  });
});

describe("arrangeRequests", () => {
  const state = (kind: PillKind) => ({ kind, id: kind });
  const [approval, question] = [state("approval"), state("question")];
  const [working, voice] = [state("working"), state("voice")];

  it("opens one request and leaves the others behind it", () => {
    const arranged = { face: approval, behind: [question, working] };
    expect(arrangeRequests(arranged, "approval")).toEqual({
      face: approval,
      request: approval,
      behind: [question, working],
    });
    expect(arrangeRequests(arranged, "question")).toEqual({
      face: question,
      request: question,
      behind: [approval, working],
    });
  });

  it("keeps the request's card under a face that presses more", () => {
    expect(arrangeRequests({ face: voice, behind: [approval, question] }, "question")).toEqual({
      face: voice,
      request: question,
      behind: [approval],
    });
    expect(arrangeRequests({ face: voice, behind: [state("done"), working] }, null)).toEqual({
      face: voice,
      request: null,
      behind: [working],
    });
  });
});

it("keeps a request in front until it is answered, whatever arrives", () => {
  expect(stepFrontRequest(null, [])).toBeNull();
  expect(stepFrontRequest(null, ["question"])).toBe("question");
  expect(stepFrontRequest("question", ["approval", "question"])).toBe("question");
  expect(stepFrontRequest("question", ["approval"])).toBe("approval");
});

it("does not take a sentence begun before the question as its answer", () => {
  const question = "request:city";
  const during = stepDraftQuestion(null, { draftEmpty: false, question });
  expect(during).toBeNull();
  // Emptied, the composer offers to answer, and what is written from there on does.
  const offered = stepDraftQuestion(during, { draftEmpty: true, question });
  expect(stepDraftQuestion(offered, { draftEmpty: false, question })).toBe(question);
});

describe("deriveTurnWork", () => {
  const plan = (...statuses: ReadonlyArray<string>) =>
    item({
      type: "todo_list",
      status: "completed",
      steps: statuses.map((status, index) => ({ id: `${index}`, text: `Step ${index}`, status })),
    });

  it("reads the newest running item and the open plan of the running turn", () => {
    const work = deriveTurnWork(
      rows(
        item({ type: "command_execution", input: "old", runId: "earlier" }),
        plan("completed", "running", "pending"),
        item({ type: "command_execution", input: "ls", status: "completed" }),
        item({ type: "command_execution", input: "npm test", id: "test" }),
      ),
      "run",
    );
    expect(work).toEqual({
      step: "Running npm",
      action: { id: "test", label: "Running npm", command: "npm test", running: true },
      tasks: { done: 1, total: 3, current: "Step 1" },
    });
  });

  it("keeps the last action between two steps, as something it did", () => {
    const search = item({ type: "file_search", status: "completed", id: "search" });
    expect(deriveTurnWork(rows(search, item({ type: "reasoning" })), "run")).toMatchObject({
      step: "Thinking",
      action: { id: "search", label: "Searched files", command: null, running: false },
    });
  });

  it("says nothing about an earlier turn, a finished plan or a settled thread", () => {
    const earlier = rows(plan("running"), item({ type: "reasoning" }));
    const nothing = { step: null, action: null, tasks: null };
    expect(deriveTurnWork(earlier, "next")).toEqual(nothing);
    expect(deriveTurnWork(earlier, null)).toEqual(nothing);
    expect(deriveTurnWork(rows(plan("completed", "completed")), "run")).toEqual(nothing);
  });
});

it.each([
  [0, "0s"],
  [-5_000, "0s"],
  [59_900, "59s"],
  [61_000, "1m 01s"],
  [3_900_000, "1h 05m"],
])("pillElapsed after %d ms is %s", (elapsed, label) => {
  const startedAt = "2026-12-24T10:00:00.000Z";
  expect(pillElapsed(startedAt, Date.parse(startedAt) + elapsed)).toBe(label);
});

describe("stepSettled", () => {
  const step = (
    state: SettledState | null,
    value: string | null,
    at: number,
    { key = "turn", settlePassed = false } = {},
  ) => stepSettled(state, { key, value, settlePassed }, () => at);

  it("names a step once it lasts, and keeps it until another one does", () => {
    const first = step(null, "Searching files", 0);
    expect(first.settled).toBeNull();
    expect(step(first, "Searching files", 900)).toBe(first);
    const named = step(first, "Searching files", 1_500, { settlePassed: true });
    expect(named).toMatchObject({ settled: "Searching files", settlesAt: null });

    // A pause and a burst of short steps leave the label alone, each restarting the wait.
    const pause = step(named, null, 2_000);
    const burst = step(pause, "Reading a.ts", 2_300);
    expect(burst).toMatchObject({ settled: "Searching files", next: "Reading a.ts" });
    expect(burst.settlesAt).toBe(3_800);
    expect(step(burst, "Searching files", 2_600)).toMatchObject({
      settled: "Searching files",
      settlesAt: null,
    });
    // Nothing named for long enough is nothing to say.
    expect(step(pause, null, 3_500, { settlePassed: true }).settled).toBeNull();
    expect(step(named, "Thinking", 0, { key: "next turn" }).settled).toBeNull();
  });
});

describe("stepTurnDone", () => {
  const startedAt = "2026-12-24T10:00:00.000Z";
  const ended = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(Date.parse(startedAt) + ms));
  const run = { key: "a", startedAt, completedAt: null, hidePassed: false };
  const over = (ms: number) => ({ ...run, startedAt: null, completedAt: ended(ms) });
  const never = () => {
    throw new Error("read the clock");
  };
  // The server's clock runs an hour ahead of this device.
  const ahead = (deviceMs: number) => deviceMs + 3_600_000;
  const at = (ms: number) => () => Date.parse(startedAt) + ms - 3_600_000;
  const step = (
    state: TurnDoneState | null,
    input: Parameters<typeof stepTurnDone>[1],
    now: () => number,
  ) => stepTurnDone(state, input, now, ahead);

  it("says how long a turn took once it was seen running and ended well", () => {
    const running = step(null, run, never);
    // The server's start replaces the local one a moment in; it is still the same turn.
    const confirmed = "2026-12-24T10:00:01.000Z";
    expect(step(running, { ...run, startedAt: confirmed }, never)).toEqual({
      phase: "running",
      key: "a",
      startedAt: confirmed,
      seed: startedAt,
    });
    // Noticed two seconds late, on a device whose clock is off: the turn took what it took.
    const done = step(running, over(134_000), at(136_000));
    expect(done).toMatchObject({ phase: "done", tookMs: 134_000 });
    expect(step(done, over(134_000), never)).toBe(done);
    expect(step(done, { ...over(134_000), hidePassed: true }, never).phase).toBe("idle");
  });

  it("stays quiet about a turn nobody saw run, a short or failed one, and one long over", () => {
    const running = step(null, run, never);
    expect(step(null, over(134_000), never).phase).toBe("idle");
    expect(step(running, { ...over(134_000), key: "b" }, never).phase).toBe("idle");
    expect(step(running, { ...run, startedAt: null }, never).phase).toBe("idle");
    expect(step(running, over(PILL_DONE_MIN_TURN_MS - 1), at(10_000)).phase).toBe("idle");
    // The phone was locked for twenty minutes.
    expect(step(running, over(134_000), at(1_200_000)).phase).toBe("idle");
  });
});
