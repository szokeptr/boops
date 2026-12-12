import type { Artifact, ArtifactVersion } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { artifactThumbnailId } from "./artifactThumbnails";

const version = (number: number, captured: boolean) =>
  ({
    version: number,
    attachmentId: `page-${number}-html`,
    threadId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...(captured
      ? { thumbnails: { light: `light-${number}-jpg`, dark: `dark-${number}-jpg` } }
      : {}),
  }) as ArtifactVersion;

const artifact = (versions: ReadonlyArray<ArtifactVersion>) => ({ versions }) as Artifact;

describe("artifactThumbnailId", () => {
  it.each([
    {
      name: "newest version in the theme",
      versions: [version(1, true), version(2, true)],
      theme: "dark",
      at: undefined,
      expected: "dark-2-jpg",
    },
    {
      name: "named older version",
      versions: [version(1, true), version(2, true)],
      theme: "light",
      at: 1,
      expected: "light-1-jpg",
    },
    {
      name: "newest not captured yet, no older fallback",
      versions: [version(1, true), version(2, false)],
      theme: "light",
      at: undefined,
      expected: null,
    },
    {
      name: "named version that no longer exists",
      versions: [version(2, true)],
      theme: "light",
      at: 1,
      expected: null,
    },
    { name: "no versions", versions: [], theme: "dark", at: undefined, expected: null },
  ] as const)("$name", ({ versions, theme, at, expected }) => {
    expect(artifactThumbnailId(artifact(versions), theme, at)).toBe(expected);
  });
});
