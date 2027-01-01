import { describe, expect, it } from "vite-plus/test";

import {
  ARTIFACT_POINT_PICKED_METHOD,
  readArtifactPointNativeMessage,
  readArtifactPointPick,
  readArtifactScroll,
} from "./artifactPoint.ts";

describe("readArtifactPointPick", () => {
  it("accepts a pick and clamps what the page controls", () => {
    expect(
      readArtifactPointPick({
        tagName: " BUTTON ",
        selector: "",
        text: "x".repeat(500),
        htmlPreview: "<button>Add</button>",
        styles: 4,
      }),
    ).toEqual({
      tagName: "button",
      selector: null,
      text: "x".repeat(80),
      htmlPreview: "<button>Add</button>",
      styles: "",
    });
    for (const params of [null, "button", { tagName: "" }, { tagName: "<img onerror>" }]) {
      expect(readArtifactPointPick(params)).toBeNull();
    }
  });

  it("reads only point messages from a native WebView", () => {
    const params = { tagName: "h2" };
    expect(
      readArtifactPointNativeMessage(
        JSON.stringify({ type: ARTIFACT_POINT_PICKED_METHOD, params }),
      ),
    ).toEqual({ method: ARTIFACT_POINT_PICKED_METHOD, params });
    expect(
      readArtifactPointNativeMessage(JSON.stringify({ token: "t", message: null })),
    ).toBeNull();
    expect(readArtifactPointNativeMessage("t3/notifications/point-{")).toBeNull();
  });
});

it.each([
  [{ y: 412.4 }, 412],
  [{ y: -47 }, 0],
  [{ y: Number.NaN }, null],
  [{ y: "0);alert(1" }, null],
  [null, null],
])("reads a page's scroll position from %j as %j", (params, y) => {
  expect(readArtifactScroll(params)).toBe(y);
});
