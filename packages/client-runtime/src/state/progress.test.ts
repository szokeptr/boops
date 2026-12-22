import { EnvironmentId, type ProgressItem } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { foldProgress, type ProgressEntry } from "./progress.ts";

const work = (state: ProgressItem["state"], count: number): ProgressEntry[] =>
  Array.from({ length: count }, (_, index) => ({
    environmentId: EnvironmentId.make("laptop"),
    canAct: true,
    item: { id: `${state}-${index}`, state } as ProgressItem,
  }));
const folded = (...groups: ReadonlyArray<ReadonlyArray<ProgressEntry>>) =>
  foldProgress(groups.flat()).map(({ item }) => item.state);

it("folds results before running work, and never folds what needs a look", () => {
  expect(folded(work("working", 6), work("done", 3))).toEqual(Array(5).fill("working"));
  expect(folded(work("working", 3), work("done", 4))).toEqual([
    ...Array(3).fill("working"),
    ...Array(2).fill("done"),
  ]);
  expect(folded(work("failed", 6), work("working", 5))).toEqual([
    ...Array(6).fill("failed"),
    ...Array(3).fill("working"),
  ]);
  // One more row costs what the button would.
  expect(folded(work("working", 6))).toHaveLength(6);
});
