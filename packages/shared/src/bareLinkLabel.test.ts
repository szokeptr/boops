import { describe, expect, it } from "@effect/vitest";

import { bareUrlLinkLabel } from "./bareLinkLabel.ts";

describe("bareUrlLinkLabel", () => {
  it.each([
    ["https://mail.google.com/mail/u/?authuser=me@example.com#all/1a274019d65c93ca", "Gmail"],
    ["https://docs.google.com/document/d/abc/edit", "Google Docs"],
    ["https://docs.google.com/spreadsheets/d/abc/edit#gid=0", "Google Sheets"],
    ["https://docs.google.com/presentation/d/abc", "Google Slides"],
    ["https://drive.google.com/drive/folders/abc", "Google Drive"],
    ["https://calendar.google.com/calendar/r/eventedit/abc", "Google Calendar"],
    ["https://github.com", "GitHub"],
    ["https://github.com/pingdotgg", "GitHub pingdotgg"],
    ["https://github.com/pingdotgg/t3code/blob/main/README.md", "GitHub pingdotgg/t3code"],
    ["https://github.com/pingdotgg/t3code/pull/123", "pingdotgg/t3code#123"],
    ["https://github.com/pingdotgg/t3code/issues/45#issuecomment-1", "pingdotgg/t3code#45"],
    ["https://x.com/theo/status/2136193752117252340?s=46", "x.com/theo/status/2136193752117252340"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube.com/watch?v=dQw4w9WgXcQ"],
    ["https://www.example.com", "example.com"],
    ["https://www.example.com/a/path/#part", "example.com/a/path"],
    [
      "https://www.example.com/2026/12/a-very-long-headline-about-something",
      "example.com/2026/12/a-very-long-headline-ab…",
    ],
    ["https://evil.example/%E2%80%AEmoc.knab", "evil.example/moc.knab"],
    ["http://localhost:5173/app", "localhost:5173/app"],
  ])("labels the bare URL %s as %s", (url, label) => {
    expect(bareUrlLinkLabel(url, url)).toBe(label);
  });

  it.each([
    ["GFM www autolink", "www.example.com/docs", "http://www.example.com/docs", "example.com/docs"],
    ["trailing slash", "https://example.com", "https://example.com/", "example.com"],
    [
      "percent-encoded href",
      "https://example.com/café",
      "https://example.com/caf%C3%A9",
      "example.com/café",
    ],
  ])("treats a %s as bare", (_, text, href, label) => {
    expect(bareUrlLinkLabel(text, href)).toBe(label);
  });

  it.each([
    ["label of many slashes", `x${"/".repeat(100_000)}x`, "https://example.com/a"],
    ["written label", "the inbox", "https://mail.google.com/mail/u/0"],
    ["different URL as text", "https://example.com/a", "https://example.com/b"],
    ["mailto autolink", "me@example.com", "mailto:me@example.com"],
    ["unparseable href", "not a url", "not a url"],
  ])("keeps a %s", (_, text, href) => {
    expect(bareUrlLinkLabel(text, href)).toBeNull();
  });
});
