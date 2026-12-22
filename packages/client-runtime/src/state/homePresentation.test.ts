import { describe, expect, it } from "vite-plus/test";

import { taskTimeLabel, workingLabel } from "./homePresentation.ts";

describe("taskTimeLabel", () => {
  // Local wall-clock times, so the day words hold in any time zone.
  const local = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const now = Date.parse(local(13, 10));
  it.each([
    ["reminder", local(13, 9), /^Overdue$/],
    ["event", local(13, 9), /^Now$/],
    ["reminder", local(13, 23), /^Today .*11/],
    ["reminder", local(14, 1), /^Tomorrow /],
    ["event", local(16, 9), /^Wednesday /],
    ["event", local(20, 9), /^Dec 20 /],
  ])("labels a %s at %s", (type, at, label) => {
    expect(taskTimeLabel({ type, at }, now)).toMatch(label);
  });
});

describe("workingLabel", () => {
  it.each([
    [[], null],
    [["Ledger"], "Ledger is working"],
    [["Ledger", "Domino"], "Ledger and Domino are working"],
    [["Ledger", "Domino", "Hearth"], "Ledger and 2 more are working"],
  ])("reads %j as %s", (names, label) => {
    expect(workingLabel(names)).toBe(label);
  });
});
