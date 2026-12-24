import { describe, expect, it } from "vite-plus/test";

import { customAddressProblem, normalizeCustomAddress } from "./customAddress.ts";

describe("customAddressProblem", () => {
  it.each([
    ["peter", null],
    ["szoke-peter", null],
    ["42nd-street", null],
    ["pineapple", null],
    ["ab", "format"],
    ["a".repeat(33), "format"],
    ["-peter", "format"],
    ["peter-", "format"],
    ["xn--pter-bpa", "format"],
    ["my.site", "format"],
    ["péter", "format"],
    ["my_site", "format"],
    ["app", "reserved"],
    ["relay", "reserved"],
    ["www", "reserved"],
    ["clerk", "reserved"],
    ["prod-c12b701ae8ff6322", "reserved"],
    ["mine-c12b701ae8ff6322", "reserved"],
    ["relay-dev-julius", "reserved"],
    ["paypal-login", "reserved"],
    ["my-apple-id", "reserved"],
    ["paypallogin", "reserved"],
    ["g00gle-drive", "reserved"],
    ["pay-pal", "reserved"],
    ["boops-support", "reserved"],
    ["getboops-help", "reserved"],
  ])("%s", (label, expected) => {
    expect(customAddressProblem(label)).toBe(expected);
  });

  it("accepts what a person types", () => {
    expect(customAddressProblem(normalizeCustomAddress("  Peter "))).toBeNull();
  });
});
