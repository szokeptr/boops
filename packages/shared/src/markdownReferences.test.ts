import { expect, it } from "vite-plus/test";

import { markdownReferences } from "./markdownReferences.ts";

it("finds the images and links a message shows, but not those in code", () => {
  const markdown = [
    "![A chart](/tmp/chart.png) beside [the **docs**](https://docs.example.com) and https://bare.example.com/x.",
    "",
    "[Ref style][docs], [![badge](https://img.example.com/b.svg)](https://ci.example.com)",
    "",
    "`https://inline.example.com`",
    "",
    "```",
    "[fenced](https://fenced.example.com)",
    "```",
    "",
    "[docs]: https://ref.example.com",
  ].join("\n");
  expect(
    markdownReferences(markdown, "assistant").map(({ type, destination, label }) => [
      type,
      destination,
      label,
    ]),
  ).toEqual([
    ["image", "/tmp/chart.png", "A chart"],
    ["link", "https://docs.example.com", "the docs"],
    ["link", "https://bare.example.com/x", "https://bare.example.com/x"],
    ["link", "https://ref.example.com", "Ref style"],
    ["link", "https://ci.example.com", ""],
    ["image", "https://img.example.com/b.svg", "badge"],
  ]);
});
