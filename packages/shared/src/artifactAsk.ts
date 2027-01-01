import type {
  Artifact,
  ArtifactContextRecord,
  ArtifactReference,
  ArtifactVersion,
  ComposerContextId,
  ComposerContextRecord,
  OrchestrationMessageContext,
} from "@t3tools/contracts";

import { artifactPointContextRecord, type ArtifactPointPick } from "./artifactPoint.ts";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
  sanitizeComposerContextLabel,
  toKindScopedComposerContextId,
} from "./composerContextReferences.ts";

/** What was pointed at, and on which version: a newer one may have loaded since. */
export interface ArtifactAskPick {
  readonly element: ArtifactPointPick;
  readonly version: number;
}

/** What a message written from an open artifact sends: the artifact first, then what was pointed at. */
export function artifactAskMessage(input: {
  readonly artifact: ArtifactReference;
  readonly pick: ArtifactAskPick | null;
  readonly elementContextId: ComposerContextId;
  readonly text: string;
}): { readonly text: string; readonly context: OrchestrationMessageContext } {
  const { artifact, pick } = input;
  const about: ArtifactContextRecord = {
    version: 1,
    kind: "artifact",
    contextId: toKindScopedComposerContextId("artifact", artifact.artifactId),
    label: sanitizeComposerContextLabel(artifact.title, "artifact"),
    artifact,
  };
  const element =
    pick === null
      ? null
      : artifactPointContextRecord({
          contextId: input.elementContextId,
          artifact: { ...artifact, version: pick.version },
          pick: pick.element,
        });
  const comment = input.text.trim();
  return {
    text: `${formatComposerContextReference(about)}\n${
      element === null ? comment : `${formatComposerContextReference(element)} ${comment}`
    }`,
    context: { version: 1, records: element === null ? [about] : [about, element] },
  };
}

const isArtifactContextRecord = (record: ComposerContextRecord): record is ArtifactContextRecord =>
  record.kind === "artifact" && "artifact" in record;

export interface MessageArtifact {
  readonly artifact: ArtifactReference;
  /** The reference as the message writes it. */
  readonly source: string;
}

/** Splits off the artifact reference a message opens with, by its text alone. */
export function splitLeadingArtifact(text: string) {
  const [first] = text.startsWith("[") ? collectComposerContextReferences(text) : [];
  return first?.start === 0 && first.kind === "artifact"
    ? {
        about: { ...first, source: text.slice(0, first.end) },
        text: text.slice(first.end).trimStart(),
      }
    : { about: null, text };
}

/** Splits off the artifact a message opens with, so clients can show it over the words. */
export function splitMessageArtifact(
  text: string,
  records: ReadonlyArray<ComposerContextRecord> | undefined,
): { readonly about: MessageArtifact | null; readonly text: string } {
  const split = splitLeadingArtifact(text);
  const record = records?.find((candidate) => candidate.contextId === split.about?.contextId);
  return split.about !== null && record !== undefined && isArtifactContextRecord(record)
    ? { about: { artifact: record.artifact, source: split.about.source }, text: split.text }
    : { about: null, text };
}

/**
 * The version a viewer shows: the newest, or an earlier one the reader picked. Asking for a change
 * ends the pick once the answer publishes a version newer than `askedAt`.
 */
export function artifactVersionOnScreen(
  versions: Artifact["versions"],
  picked: number | null,
  askedAt: number | null,
): ArtifactVersion | null {
  const latest = versions.at(-1) ?? null;
  if (latest === null || picked === null || (askedAt !== null && latest.version > askedAt)) {
    return latest;
  }
  return versions.find((version) => version.version === picked) ?? latest;
}
