import { NodeId, ProgressItemId, ProgressKey, ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  applyAnswer,
  applyReport,
  applySighting,
  progressHidesAt,
  progressLeavesAt,
  type ProgressSighting,
  shownProgress,
  type TrackedProgress,
} from "./progressRules.ts";

const START = Date.parse("2026-12-10T12:00:00Z");
const at = (minutes: number) => DateTime.formatIso(DateTime.makeUnsafe(START + minutes * 60_000));

const tracked = (
  item: Partial<TrackedProgress["item"]> = {},
  rest: Partial<Omit<TrackedProgress, "item">> = {},
): TrackedProgress => ({
  item: {
    id: ProgressItemId.make("progress-1"),
    projectId: ProjectId.make("bot-1"),
    conversationId: null,
    choices: [],
    key: ProgressKey.make("trip"),
    title: "Plan the trip",
    state: "working",
    note: null,
    steps: [],
    step: null,
    count: null,
    eta: null,
    firstEta: null,
    follows: {
      type: "remote-thread",
      server: "t3_1",
      threadId: ThreadId.make("remote-1"),
    },
    startedAt: at(0),
    activeAt: at(0),
    updatedAt: at(0),
    endedAt: null,
    ...item,
  },
  auto: false,
  hidden: false,
  originThreadId: ThreadId.make("main-1"),
  question: null,
  line: null,
  wake: null,
  reportAt: null,
  paceFrom: null,
  ...rest,
});

const working = (minutes: number, rest: Partial<ProgressSighting> = {}): ProgressSighting => ({
  state: "working",
  line: null,
  activeAt: at(minutes),
  ...rest,
});

describe("applySighting", () => {
  it("shows what the work says next, but never repeats an old line over the bot's own note", () => {
    const said = applySighting(tracked(), working(1, { line: "Comparing **ferries**" }), at(1));
    expect(said.item.note).toBe("Comparing ferries");
    const noted = applyReport(said, { note: "Two ferries left to check" }, at(2));
    const again = applySighting(noted, working(3, { line: "Comparing **ferries**" }), at(3));
    expect(again.item.note).toBe("Two ferries left to check");
    const news = applySighting(again, working(4, { line: "Booked the 9:40" }), at(4));
    expect(news.item.note).toBe("Booked the 9:40");
  });

  it("wakes the bot at once for a question, and the user only once the bot had time to answer", () => {
    const question = {
      id: "q1",
      since: at(10),
      text: "Cabin or deck seats?",
      choices: ["Cabin", "Deck", "x".repeat(90)],
    };
    const asked = applySighting(tracked(), working(10, { question }), at(10));
    expect([asked.item.state, asked.wake?.kind]).toEqual(["working", "question"]);
    const later = applySighting({ ...asked, wake: null }, working(14, { question }), at(14));
    expect([later.item.state, later.item.note]).toEqual(["needs-you", "Cabin or deck seats?"]);
    expect(later.item.choices).toEqual(["Cabin", "Deck"]);
    expect(later.wake).toBeNull();
    // Answered, the bot gets its time again to pass that on before the user is asked once more.
    const replied = applyAnswer(later, "Deck", at(15));
    expect(replied.item).toMatchObject({ state: "working", choices: [], note: "You said: Deck" });
    const passing = applySighting(replied, working(17, { question }), at(17));
    expect(passing.item.state).toBe("working");
    expect(applySighting(passing, working(19, { question }), at(19)).item.state).toBe("needs-you");
    expect(applySighting(passing, working(19), at(19)).item.state).toBe("working");
  });

  it("keeps waiting the bot declared while the work goes on", () => {
    const held = applyReport(tracked(), { state: "needs-you", note: "Pick a cabin" }, at(1));
    const chatter = applySighting(held, working(5, { line: "Still searching" }), at(5));
    expect([chatter.item.state, chatter.item.note]).toEqual(["needs-you", "Pick a cabin"]);
  });

  it("ends with the work, and wakes the bot unless it saw the ending itself", () => {
    const ended = applySighting(
      tracked(),
      { state: "failed", line: "No seats left", activeAt: at(9) },
      at(9),
    );
    expect(ended.item).toMatchObject({ state: "failed", note: "No seats left", endedAt: at(9) });
    expect(ended.wake).toEqual({ kind: "ended", ref: at(9) });
    const known = applySighting(
      tracked(),
      { state: "done", line: null, activeAt: at(9), known: true },
      at(9),
    );
    expect(known.wake).toBeNull();
    // Helpers wake their bot by themselves.
    const helper = applySighting(
      tracked({ follows: { type: "thread", threadId: ThreadId.make("t") } }),
      { state: "done", line: null, activeAt: at(9) },
      at(9),
    );
    expect(helper.wake).toBeNull();
  });

  it("leaves an item alone when a look finds nothing new", () => {
    const before = tracked();
    expect(applySighting(before, working(2), at(2))).toEqual(before);
    expect(applySighting(before, working(6), at(6)).item.activeAt).toBe(at(6));
  });
});

describe("applyReport", () => {
  it("remembers the first promise when the eta slips", () => {
    const promised = applyReport(tracked(), { eta: at(60) }, at(0));
    const slipped = applyReport(promised, { eta: at(180) }, at(50));
    expect([slipped.item.eta, slipped.item.firstEta]).toEqual([at(180), at(60)]);
  });

  it("guesses the end from the pace, and drops the guess for a promise", () => {
    const from = applyReport(tracked(), { done: 0, total: 40 }, at(0));
    expect(from.item.eta).toBeNull();
    const paced = applyReport(from, { done: 10 }, at(10));
    expect([paced.item.eta, paced.item.firstEta]).toEqual([at(40), null]);
    // Counting from the start again starts the pace again.
    const restarted = applyReport(paced, { done: 1 }, at(20));
    expect(restarted.item.eta).toBeNull();
    expect(applyReport(restarted, { done: 11 }, at(30)).item.eta).toBe(at(59));
    const promised = applyReport(paced, { done: 11, eta: at(90) }, at(11));
    expect([promised.item.eta, promised.item.firstEta]).toEqual([at(90), at(90)]);
    expect(applyReport(promised, { done: 30 }, at(20)).item.eta).toBe(at(90));
  });

  it("keeps the step within the steps, and starts over when an ended item reopens", () => {
    expect(applyReport(tracked(), { steps: ["Plan it"] }, at(1)).item.step).toBeNull();
    const stepped = applyReport(tracked(), { steps: ["Search", "Book"], step: 9 }, at(1));
    expect(stepped.item.step).toBe(2);
    const done = applyReport(stepped, { state: "done", note: "Booked" }, at(2));
    expect(done.item.endedAt).toBe(at(2));
    // Saying more about a result later does not make it fresh again.
    const retold = applyReport(done, { state: "done", note: "Booked for two" }, at(20));
    expect(retold.item).toMatchObject({ note: "Booked for two", endedAt: at(2) });
    const failed = applyReport(done, { state: "failed" }, at(20));
    expect(failed.item.endedAt).toBe(at(20));
    expect(applyReport(failed, { state: "failed" }, at(40)).item.endedAt).toBe(at(40));
    const reopened = applyReport(done, { note: "Changing the date" }, at(30));
    expect(reopened.item).toMatchObject({
      state: "working",
      startedAt: at(30),
      endedAt: null,
      note: "Changing the date",
    });
  });
});

describe("progressHidesAt and progressLeavesAt", () => {
  const hours = (time: number | null) => (time === null ? null : (time - START) / 3_600_000);
  const leaves = (entry: TrackedProgress) => hours(progressLeavesAt(entry));
  const hides = (entry: TrackedProgress) => hours(progressHidesAt(entry));
  it("takes results off the list in minutes but keeps them for hours, shows failures for a day, and drops what nobody will look for", () => {
    const ended = { startedAt: at(0), endedAt: at(60) };
    const done = tracked({ ...ended, state: "done" });
    expect([hides(done), leaves(done)]).toEqual([1 + 10 / 60, 5]);
    const failed = tracked({ ...ended, state: "failed" }, { auto: true });
    expect([hides(failed), leaves(failed)]).toEqual([25, 25]);
    const wake = { kind: "ended" as const, ref: at(60) };
    expect(leaves(tracked({ ...ended, state: "failed" }, { wake }))).toBeNull();
    const short = { startedAt: at(55), endedAt: at(60), state: "done" as const };
    const helper = { type: "task", taskId: NodeId.make("h"), threadId: null } as const;
    expect(leaves(tracked({ ...short, follows: helper }, { auto: true }))).toBe(1);
    expect(leaves(tracked(short))).toBe(5);
  });

  it("never drops followed work, and lets unattended work go three days past its promise", () => {
    expect(leaves(tracked())).toBeNull();
    expect(leaves(tracked({ follows: null }))).toBe(72);
    expect(leaves(tracked({ follows: null, eta: at(60 * 24) }))).toBe(96);
  });
});

describe("shownProgress", () => {
  const helperThread = ThreadId.make("helper-thread");
  const task = { type: "task", taskId: NodeId.make("h"), threadId: helperThread } as const;
  const work = (
    title: string,
    item: Partial<TrackedProgress["item"]>,
    rest: Partial<Omit<TrackedProgress, "item">> = {},
  ) =>
    tracked({ id: ProgressItemId.make(title), title, follows: { type: "script" }, ...item }, rest);
  const shown = (minutes: number, ...all: ReadonlyArray<TrackedProgress>) =>
    shownProgress(all, START + minutes * 60_000).map((item) => item.title);
  const part = { originThreadId: helperThread };
  const done = { state: "done", endedAt: at(60) } as const;

  it("lists what runs and what ended minutes ago, not a history", () => {
    const all = [
      work("Film", {}),
      work("Fresh", { state: "done", endedAt: at(55) }),
      work("Old", { state: "done", endedAt: at(20) }),
      work("Stopped", { state: "stopped", endedAt: at(20) }),
      work("Broken", { state: "failed", endedAt: at(20) }),
      // Its bot has yet to be told, which keeps the item but not its row.
      work("Untold", { state: "done", endedAt: at(20) }, { wake: { kind: "ended", ref: at(20) } }),
    ];
    expect(shown(60, ...all)).toEqual(["Film", "Fresh", "Broken"]);
  });

  it("shows a helper's own work as the helper, until it needs the user or outlives it", () => {
    const helper = work("Clean up photos", { follows: task });
    const parts = [
      work("Move 2018", done, part),
      work("Move 2019", {}, part),
      work("Move 2020", { state: "failed", endedAt: at(60) }, part),
      work("Pick a disk", { state: "needs-you" }, part),
      work("Another job", {}),
    ];
    const own = ["Pick a disk", "Another job"];
    expect(shown(61, helper, ...parts)).toEqual(["Clean up photos", ...own]);
    // Hiding a job hides all of it.
    expect(shown(61, { ...helper, hidden: true }, ...parts)).toEqual(own);
    const ended = work("Clean up photos", { ...done, follows: task });
    expect(shown(61, ended, ...parts)).toEqual(["Clean up photos", "Move 2019", ...own]);
    expect(shown(61, { ...ended, hidden: true }, ...parts)).toEqual(["Move 2019", ...own]);
    // What went on after the helper says how it ended, too.
    const late = work("Move 2019", { state: "failed", endedAt: at(90) }, part);
    expect(shown(91, ended, late)).toEqual(["Move 2019"]);
  });

  it("keeps a thread elsewhere listed for itself when a helper started it", () => {
    const remote = tracked({ title: "Fix sign-in" }, part);
    const watcher = work("Watch it", { follows: task }, { hidden: true });
    expect(shown(5, watcher, remote)).toEqual(["Fix sign-in"]);
  });
});
