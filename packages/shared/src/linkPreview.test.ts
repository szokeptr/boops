import { describe, expect, it } from "vite-plus/test";

import { linkPreviewText, messagePreviewUrl, previewableUrl } from "./linkPreview.ts";

const POST = "https://x.com/theo/status/2136193752117252340?s=46";

describe("messagePreviewUrl", () => {
  it.each([
    ["a link under a line of text", `run these on relay:\n\n${POST}`, POST],
    ["the first of several links", `${POST}\nhttps://example.com/b`, POST],
    ["a link inside a sentence", `look at ${POST}, wow`, POST],
    ["a link in brackets", "(see https://example.com/a)", "https://example.com/a"],
    [
      "an address with brackets of its own",
      "https://en.wikipedia.org/wiki/Budapest_(film).",
      "https://en.wikipedia.org/wiki/Budapest_(film)",
    ],
    ["an address without a scheme", "www.example.com/a", "http://www.example.com/a"],
    ["the first public link", `http://localhost:3000 and ${POST}`, POST],
    ["no labelled link", "[the post](https://example.com/a)", null],
    ["no link in code", "run `curl https://example.com/a`", null],
    ["no link in a code block", "```\ncurl https://example.com/a\n```", null],
    ["no text without a link", "lunch at 12?", null],
  ])("previews %s in the user's message", (_, text, expected) => {
    expect(messagePreviewUrl(text, "user")).toBe(expected);
  });

  it.each([
    ["its only link, pasted as an address", `found it: ${POST}`, POST],
    [
      "its only link, labelled on a line of its own",
      "booked!\n\n[Kiosk Budapest](https://kiosk.hu/a)",
      "https://kiosk.hu/a",
    ],
    ["the same link written twice", `${POST}\n\n${POST}`, POST],
    ["no labelled link inside a sentence", "opened [the PR](https://example.com/a) for you", null],
    ["no labelled link in a list", "- [Kiosk](https://kiosk.hu/a)", null],
    ["no reply with two links", `${POST} or https://example.com/b`, null],
    [
      "no list of sources",
      "Sources:\n- [One](https://example.com/1)\n- [Two](https://example.com/2)",
      null,
    ],
    ["no image", "![a chart](https://example.com/chart.png)", null],
  ])("previews %s in a reply", (_, text, expected) => {
    expect(messagePreviewUrl(text, "bot")).toBe(expected);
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
    ["before the page answers", null, "x.com/theo/status/2136193752117252340", "x.com"],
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
    ["https://example.com/a-short-page", "example.com/a-short-page"],
    ["https://example.com/order/8f14e45f-ceea-467f-a83c-0123456789ab", null],
  ])("reads what %s spells out", (href, title) => {
    expect(linkPreviewText(href, null).title).toBe(
      title ?? href.replace("https://", "").slice(0, 43) + "…",
    );
  });
});
