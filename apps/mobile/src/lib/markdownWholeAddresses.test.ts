import { describe, expect, it } from "vite-plus/test";

import { markdownWithWholeAddresses } from "./markdownDocument";

describe("markdownWithWholeAddresses", () => {
  it.each([
    "https://docs.google.com/spreadsheets/d/1abc/edit#gid=0",
    "https://mail.google.com/mail/u/0/#inbox/FMfcg",
    "https://www.google.com/maps/place/Budapest/@47.48,18.97,11z/data=!3m1!4b1",
    "https://example.com/login?next=https://example.com/a",
    "https://example.com/árvíz",
  ])("brackets %s, which md4c does not link whole", (address) => {
    expect(markdownWithWholeAddresses(`see ${address}, ok?`)).toBe(`see <${address}>, ok?`);
  });

  it.each([
    ["an address md4c links itself", "https://example.com/a?b=c&d=e#part"],
    ["a labelled link", "[sheet](https://example.com/edit#gid=0)"],
    ["an address used as its own label", "[https://a.com/#x=1](https://a.com/#x=1)"],
    ["a bracketed address", "<https://example.com/edit#gid=0>"],
    ["inline code", "`https://example.com/edit#gid=0`"],
    ["a code block", "```\nhttps://example.com/edit#gid=0\n```"],
  ])("leaves %s as written", (_, markdown) => {
    expect(markdownWithWholeAddresses(markdown)).toBe(markdown);
  });
});
