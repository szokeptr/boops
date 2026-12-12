import type { Artifact } from "@t3tools/contracts";

/** A version's capture in the app's theme; the newest version unless one is named. */
export function artifactThumbnailId(
  artifact: Artifact,
  theme: "light" | "dark",
  version?: number,
): string | null {
  const entry =
    version === undefined
      ? artifact.versions.at(-1)
      : artifact.versions.find((candidate) => candidate.version === version);
  return entry?.thumbnails?.[theme] ?? null;
}
