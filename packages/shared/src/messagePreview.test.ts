import { describe, expect, it } from "vite-plus/test";

import { messagePreview } from "./messagePreview.ts";

describe("messagePreview", () => {
  it.each([
    ["**Habits:** 2 litres of _water_ a day", "Habits: 2 litres of water a day"],
    ["## Today\n\n- [x] ran 5 km\n- read `Dune`\n1. sleep", "Today ran 5 km read Dune sleep"],
    ["> quoted *idea* and ~~old~~ new", "quoted idea and old new"],
    [
      "See [the plan](https://x.test/plan) and ![chart](c.png) <https://x.test>",
      "See the plan and chart https://x.test",
    ],
    ["```ts\nconst a = 1;\n```\n---\ndone", "const a = 1; done"],
    ["| day | km |\n| --- | --- |\n| Mon | 5 |", "day km Mon 5"],
    ["snake_case_name and 2 * 3 * 4 stay", "snake_case_name and 2 * 3 * 4 stay"],
    [
      "[Trip budget](t3-context://v1/artifact/artifact_a1)\nmake the header smaller",
      "make the header smaller",
    ],
    ["**", "**"],
    ["  \n\n ", null],
  ])("turns %j into plain text", (markdown, preview) => {
    expect(messagePreview(markdown)).toBe(preview);
  });
});
