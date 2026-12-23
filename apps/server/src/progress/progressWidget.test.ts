import {
  BotWidgetSpec,
  type ProgressItem,
  ProgressItemId,
  ProgressKey,
  ProjectId,
} from "@t3tools/contracts";
import { previewText, specProblems } from "@t3tools/shared/botWidgets";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { progressWidget } from "./progressWidget.ts";

const decodeSpec = Schema.decodeSync(BotWidgetSpec);
const NOW = Date.parse("2026-12-10T12:00:00Z");
const at = (minutes: number) => DateTime.formatIso(DateTime.makeUnsafe(NOW + minutes * 60_000));
const pip = ProjectId.make("pip");
const mochi = ProjectId.make("mochi");

const item = (title: string, rest: Partial<ProgressItem>): ProgressItem => ({
  id: ProgressItemId.make(title),
  projectId: pip,
  conversationId: null,
  choices: [],
  key: ProgressKey.make("k"),
  title,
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

it("leads with what needs the user, and opens that bot", () => {
  const widget = progressWidget(
    [
      item("Film", { count: { done: 12, total: 40 } }),
      item("Ferry tickets", { projectId: mochi, state: "needs-you", note: "Cabin or deck?" }),
    ],
    [pip, mochi],
    NOW,
  )!;
  expect(widget.projectId).toBe(mochi);
  const text = previewText(widget.spec, null);
  expect(text).toContain("1 job needs you");
  expect(text).toContain("Needs you · Cabin or deck?");
  expect(text.indexOf("Ferry tickets")).toBeLessThan(text.indexOf("Film"));
  // The phone refuses a spec bots could not publish.
  expect(specProblems(decodeSpec(widget.spec))).toEqual([]);
});

it("reads the same until the work moves, so time passing wakes no phone", () => {
  const film = item("Film", { count: { done: 12, total: 40 }, eta: at(50), note: "Scene 3" });
  const seen = (work: ProgressItem, minutes: number) =>
    JSON.stringify(progressWidget([work], [pip], NOW + minutes * 60_000));
  expect(seen({ ...film, note: "Scene 4" }, 20)).toBe(seen(film, 0));
  expect(seen({ ...film, count: { done: 20, total: 40 } }, 20)).not.toBe(seen(film, 0));
});

it("leaves results out, and stays placeable while nothing runs, until there is no bot", () => {
  const done = item("Film", { state: "done", endedAt: at(-2) });
  const idle = previewText(progressWidget([done], [pip], NOW)!.spec, null);
  expect(idle).toContain("Nothing in progress");
  expect(idle).not.toContain("Film");
  const failed = item("Backup", { state: "failed", endedAt: at(-2) });
  expect(previewText(progressWidget([done, failed], [pip], NOW)!.spec, null)).toContain("1 failed");
  expect(previewText(progressWidget([], [pip], NOW)!.spec, null)).toContain("Nothing in progress");
  expect(progressWidget([], [], NOW)).toBeNull();
});
