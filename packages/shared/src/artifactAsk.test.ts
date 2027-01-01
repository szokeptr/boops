import {
  ArtifactId,
  ComposerContextId,
  OrchestrationMessageContext,
  type ArtifactVersion,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  artifactAskMessage,
  artifactVersionOnScreen,
  splitMessageArtifact,
} from "./artifactAsk.ts";
import { projectComposerContextForProvider } from "./composerContextReferences.ts";

const artifact = { artifactId: ArtifactId.make("art_1"), title: "Groceries [May]", version: 3 };
const pick = {
  tagName: "li",
  selector: "ul > li",
  text: "Milk",
  htmlPreview: "<li>Milk</li>",
  styles: "",
};
const decodeContext = Schema.decodeUnknownSync(OrchestrationMessageContext);
const elementContextId = ComposerContextId.make("element_1");

describe("artifactAskMessage", () => {
  it("tells the agent which artifact and version the words are about, without its page", () => {
    const message = artifactAskMessage({
      artifact,
      pick: null,
      elementContextId,
      text: "  make the header smaller ",
    });
    // What the server keeps after a round trip over the wire.
    const context = decodeContext(JSON.parse(JSON.stringify(message.context)));
    const sent = projectComposerContextForProvider({
      text: message.text,
      records: context.records,
    });
    expect(sent).toContain("make the header smaller");
    expect(sent).toContain("artifact_id: art_1");
    expect(sent).toContain("version on screen: 3");
    const split = splitMessageArtifact(message.text, context.records);
    expect(split.about?.artifact).toEqual(artifact);
    expect(split.text).toBe("make the header smaller");
    expect(`${split.about?.source}\n${split.text}`).toBe(message.text);
  });

  it("adds what was pointed at", () => {
    const { text, context } = artifactAskMessage({
      artifact,
      pick: { element: pick, version: 2 },
      elementContextId,
      text: "remove",
    });
    const sent = projectComposerContextForProvider({ text, records: context.records });
    expect(sent).toContain("version on screen: 3");
    expect(sent).toContain("url: artifact://art_1?version=2");
    expect(sent).toContain("selector: ul > li");
  });
});

it("leaves a message alone when its artifact record is missing or it opens with words", () => {
  const { text, context } = artifactAskMessage({
    artifact,
    pick: null,
    elementContextId,
    text: "hi",
  });
  expect(splitMessageArtifact(text, [])).toEqual({ about: null, text });
  expect(splitMessageArtifact(`see ${text}`, context.records)).toEqual({
    about: null,
    text: `see ${text}`,
  });
});

it.each([
  ["follows the newest", null, null, 3],
  ["holds an earlier version the reader picked", 1, null, 1],
  ["holds it while the bot works on the change", 1, 3, 1],
  ["moves to the version the change made", 1, 2, 3],
  ["falls back to the newest when the picked one is gone", 9, null, 3],
])("%s", (_, picked, askedAt, expected) => {
  const versions = [1, 2, 3].map((version) => ({ version }) as ArtifactVersion);
  expect(artifactVersionOnScreen(versions, picked, askedAt)?.version).toBe(expected);
});
