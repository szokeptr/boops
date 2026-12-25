import { describe, expect, it } from "vite-plus/test";

import { linkPreviewText, messagePreviewUrl, previewableUrl } from "./linkPreview.ts";

const POST = "https://x.com/theo/status/2136193752117252340?s=46";

describe("messagePreviewUrl", () => {
  it.each([
    ["a link under a line of text", `run these on relay:\n\n${POST}`, POST],
    ["a link inside a sentence", `look at ${POST}, wow`, POST],
    ["a link in brackets", "(see https://example.com/a)", "https://example.com/a"],
    [
      "an address with brackets of its own",
      "https://en.wikipedia.org/wiki/Budapest_(film).",
      "https://en.wikipedia.org/wiki/Budapest_(film)",
    ],
    ["an address without a scheme", "www.example.com/a", "http://www.example.com/a"],
    ["the same link written twice", `${POST}\n\n${POST}`, POST],
    [
      "a labelled link on a line of its own",
      "booked!\n\n[Kiosk Budapest](https://kiosk.hu/a)",
      "https://kiosk.hu/a",
    ],
    [
      "an address with escapes",
      "[Foo](https://example.com/Foo\\_bar?a=1&amp;b=2)",
      "https://example.com/Foo_bar?a=1&b=2",
    ],
    [
      "a bare address exactly as written",
      "https://example.com/?a=1&amp;b=2",
      "https://example.com/?a=1&amp;b=2",
    ],
    [
      "a link after a loose comment mark",
      "a <!-- b https://example.com/a",
      "https://example.com/a",
    ],
    ["no message with two links", `${POST}\nhttps://example.com/b`, null],
    [
      "no list of sources",
      "Sources:\n- [One](https://example.com/1)\n- [Two](https://example.com/2)",
      null,
    ],
    ["no labelled link inside a sentence", "opened [the PR](https://example.com/a) for you", null],
    ["no labelled link in a list", "- [Kiosk](https://kiosk.hu/a)", null],
    ["no document that needs its owner", "https://docs.google.com/document/d/abc/edit", null],
    ["no link on this machine", "is http://localhost:3000/a up?", null],
    ["no link in code", "run `curl https://example.com/a`", null],
    ["no link in double-quoted code", "run ``curl https://example.com/a``", null],
    ["no link in a code block", "```\ncurl https://example.com/a\n```", null],
    ["no link in a comment", "<!-- https://example.com/a --> hi", null],
    ["no image", "![a chart](https://example.com/chart.png)", null],
    ["no text without a link", "lunch at 12?", null],
  ])("previews %s", (_, text, expected) => {
    expect(messagePreviewUrl(text)).toBe(expected);
  });
});

describe("previewableUrl", () => {
  it.each([
    "http://localhost:3000/",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://[::ffff:10.0.0.1]/",
    "http://192.168.1.1/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://printer.local/",
    "https://mac.tail1234.ts.net/",
    "https://example.com:8443/",
    "https://user:pass@example.com/",
    "ftp://example.com/",
    `https://example.com/${"a".repeat(2048)}`,
  ])("leaves %s alone", (href) => {
    expect(previewableUrl(href)).toBeNull();
  });
});

describe("linkPreviewText", () => {
  it.each([
    ["before the page answers", null, "x.com", null],
    [
      "with a title and an author",
      { title: "USE IT!!!", byline: "Theo - t3.gg" },
      "USE IT!!!",
      "x.com · Theo - t3.gg",
    ],
  ])("names the link %s", (_, preview, title, source) => {
    expect(linkPreviewText(POST, preview)).toEqual({ title, source });
  });

  it.each([
    [
      "https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster",
      "Why is processing a sorted array faster",
    ],
    [
      "https://medium.com/@ana/how-we-moved-to-one-server-3f2a91bc04d1",
      "How we moved to one server",
    ],
    [
      "https://hvg.hu/itthon/20261225_erős_szél_jön_az_ünnepekre.html",
      "Erős szél jön az ünnepekre",
    ],
    ["https://github.com/acme/my-very-long-repo", "GitHub acme/my-very-long-repo"],
    ["https://example.com/a-short-page", "example.com"],
    ["https://example.com/order/8f14e45f-ceea-467f-a83c-0123456789ab", "example.com"],
  ])("reads what %s spells out", (href, title) => {
    expect(linkPreviewText(href, null).title).toBe(title);
  });
});
