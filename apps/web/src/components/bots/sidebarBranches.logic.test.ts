import { describe, expect, it } from "vite-plus/test";

import {
  botClicked,
  branchToggled,
  followOpenBot,
  isBranchOpen,
  NO_BRANCHES,
  pointerEntered,
  pointerLeft,
  pointerRested,
  type SidebarBranches,
} from "./sidebarBranches.logic";

const open = (state: SidebarBranches, openBot: string | null) =>
  ["a", "b", "c"].filter((key) => isBranchOpen(state, openBot, key));

describe("sidebar branches", () => {
  it("follows the open bot while the pointer is elsewhere", () => {
    expect(open(followOpenBot(NO_BRANCHES, "a"), "a")).toEqual(["a"]);
    expect(open(followOpenBot(NO_BRANCHES, "b"), "b")).toEqual(["b"]);
  });

  it("moves no row until a click's pointer rests or leaves", () => {
    const inList = followOpenBot(pointerEntered(NO_BRANCHES), "a");
    const clicked = followOpenBot(botClicked(inList, "a", "b"), "b");
    expect(open(clicked, "b")).toEqual(["a"]);

    // Resting opens it, and the one it replaces stays so nothing slides up.
    const rested = followOpenBot(pointerRested(clicked, "b"), "b");
    expect(open(rested, "b")).toEqual(["a", "b"]);
    expect(open(pointerLeft(rested), "b")).toEqual(["b"]);

    expect(open(pointerLeft(clicked), "b")).toEqual(["b"]);

    // On to the next one before the first has settled, while the page still shows the first.
    const both = followOpenBot(botClicked(clicked, "b", "c"), "b");
    expect(open(both, "b")).toEqual(["a"]);
    expect(open(followOpenBot(pointerRested(both, "c"), "c"), "c")).toEqual(["a", "c"]);
  });

  it("opens at once when the bot came from the keyboard or the palette", () => {
    const inList = followOpenBot(pointerEntered(NO_BRANCHES), "a");
    expect(open(followOpenBot(inList, "c"), "c")).toEqual(["a", "c"]);
  });

  it("keeps a hand-folded bot folded only while it is open", () => {
    const folded = branchToggled(NO_BRANCHES, "a", "a", false);
    expect(open(folded, "a")).toEqual([]);
    expect(open(followOpenBot(followOpenBot(folded, "b"), "a"), "a")).toEqual(["a"]);

    const unfolded = branchToggled(NO_BRANCHES, "a", "c", true);
    expect(open(followOpenBot(unfolded, "b"), "b")).toEqual(["b", "c"]);
  });
});
