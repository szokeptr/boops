import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadStructureVisibleTurnItem } from "./models.ts";
import {
  arrangePill,
  deriveTurnWork,
  PILL_DONE_MIN_TURN_MS,
  pillElapsed,
  type PillKind,
  stepTurnDone,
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

describe("stepTurnDone", () => {
  const startedAt = "2026-12-24T10:00:00.000Z";
  const start = Date.parse(startedAt);
  const run = { key: "a", startedAt, succeeded: false, hidePassed: false };
  const over = { key: "a", startedAt: null, succeeded: true, hidePassed: false };
  const never = () => {
    throw new Error("read the clock");
  };

  it("celebrates only a long enough turn that was seen running and went well", () => {
    const running = stepTurnDone(null, run, never);
    const confirmed = { ...run, startedAt: "2026-12-24T10:00:01.000Z" };
    expect(stepTurnDone(running, confirmed, never)).toBe(running);
    const done = stepTurnDone(running, over, () => start + 134_000);
    expect(done).toMatchObject({ phase: "done", tookMs: 134_000 });
    expect(stepTurnDone(done, over, never)).toBe(done);
    expect(stepTurnDone(done, { ...over, hidePassed: true }, never).phase).toBe("idle");

    expect(stepTurnDone(null, over, never).phase).toBe("idle");
    expect(stepTurnDone(running, { ...over, key: "b" }, never).phase).toBe("idle");
    const failed = { ...over, succeeded: false };
    expect(stepTurnDone(running, failed, () => start + 134_000).phase).toBe("idle");
    const quick = () => start + PILL_DONE_MIN_TURN_MS - 1;
    expect(stepTurnDone(running, over, quick).phase).toBe("idle");
  });
});
