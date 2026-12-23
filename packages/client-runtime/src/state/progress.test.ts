import { EnvironmentId, type ProgressItem } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { finishedLine, foldProgress, listProgress, type ProgressEntry } from "./progress.ts";

const work = (state: ProgressItem["state"], count: number): ProgressEntry[] =>
  Array.from({ length: count }, (_, index) => ({
    environmentId: EnvironmentId.make("laptop"),
    canAct: true,
    item: { id: `${state}-${index}`, state } as ProgressItem,
  }));
const folded = (...groups: ReadonlyArray<ReadonlyArray<ProgressEntry>>) =>
  foldProgress(groups.flat()).map(({ item }) => item.state);

it("folds running work, and never what needs a look", () => {
  expect(folded(work("working", 8))).toEqual(Array(5).fill("working"));
  expect(folded(work("failed", 6), work("working", 5))).toEqual([
    ...Array(6).fill("failed"),
    ...Array(3).fill("working"),
  ]);
  // One more row costs what the button would.
  expect(folded(work("working", 6))).toHaveLength(6);
});

it("sets what finished apart, under a title that is true of what is listed", () => {
  const list = (...groups: ReadonlyArray<ReadonlyArray<ProgressEntry>>) => {
    const listed = listProgress(groups.flat());
    return listed && [listed.title, listed.rows.length, listed.finished.length];
  };
  const over = [work("done", 3), work("stopped", 1)];
  expect(list(work("failed", 1), work("waiting", 1), ...over)).toEqual(["In progress", 2, 4]);
  expect(list(work("failed", 1), ...over)).toEqual(["Needs a look", 1, 4]);
  expect(list(...over)).toEqual(["Just finished", 0, 4]);
  expect(list(work("stopped", 1))).toEqual(["Just stopped", 0, 1]);
  expect(list()).toBeNull();
  expect(finishedLine(over.flat()).label).toBe("3 finished, 1 stopped");
  expect(finishedLine(work("done", 2)).label).toBe("2 finished");
});
