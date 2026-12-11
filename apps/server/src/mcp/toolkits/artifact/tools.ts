import {
  ARTIFACT_DESCRIPTION_MAX_LENGTH,
  ARTIFACT_TOOL_NAME,
  ArtifactId,
  ArtifactReference,
  ArtifactTitle,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as Artifacts from "../../../artifacts/Artifacts.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const ArtifactTool = Tool.make(ARTIFACT_TOOL_NAME, {
  description: [
    "Keep an HTML page as an artifact of this bot: listed beside the chat and on the phone, opened full size, updated in place with versions.",
    "Use it for pages the person will come back to, share, or that you will update: reports, dashboards, plans, trackers, explainers, small tools. For a one-off visual answer use html_render.",
    "publish: write the page to a file, then pass file_path. Publishing the same file again adds a version, so to change an artifact edit its file and publish it again. Pass artifact_id to update one published from another file.",
    "list: this bot's artifacts. read: the file to edit for an artifact. delete: only when the person asks. open: show an existing artifact's card here.",
    "The thread shows a card for publish and open. Do not paste or describe the page.",
    "A full page in a resizable pane on desktop, about 360px on phones; make it responsive. Check it with html_preview first.",
    "Inline <style> and <script>; local images as absolute paths are inlined. Theme rules are in html_render.",
  ].join(" "),
  parameters: Schema.Struct({
    action: Schema.Literals(["publish", "list", "read", "delete", "open"]),
    file_path: Schema.optional(
      Schema.String.annotate({ description: "publish: absolute path of the HTML file." }),
    ),
    artifact_id: Schema.optional(
      ArtifactId.annotate({
        description: "read, delete, open: required. publish: the artifact to update.",
      }),
    ),
    title: Schema.optional(
      ArtifactTitle.annotate({
        description: "publish: defaults to the page's <title>, then the current title.",
      }),
    ),
    description: Schema.optional(
      Schema.String.check(Schema.isMaxLength(ARTIFACT_DESCRIPTION_MAX_LENGTH)).annotate({
        description: "publish: one sentence shown under the title in the list.",
      }),
    ),
  }),
  success: Schema.Struct({
    artifact: Schema.optional(ArtifactReference),
    artifacts: Schema.optional(
      Schema.Array(
        Schema.Struct({
          artifact_id: ArtifactId,
          title: Schema.String,
          description: Schema.NullOr(Schema.String),
          versions: Schema.Int,
          updated_at: Schema.String,
          file_path: Schema.NullOr(Schema.String),
        }),
      ),
    ),
    file_path: Schema.optional(Schema.String),
    message: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Artifacts.Artifacts,
  ],
})
  .annotate(Tool.Title, "Artifact")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

export const ArtifactToolkit = Toolkit.make(ArtifactTool);
