import {
  OrchestratorMcpFailure,
  PROGRESS_MAX_STEPS,
  PROGRESS_TOOL_NAME,
  ProgressChoices,
  ProgressItem,
  ProgressKey,
  ProgressNote,
  ProgressState,
  ProgressSteps,
  ProgressTitle,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Progress from "../../../progress/Progress.ts";
import * as ProgressChecks from "../../../progress/ProgressChecks.ts";
import { ProgressCheck } from "../../../progress/progressRules.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const described = <S extends Schema.Top>(schema: S, description: string) =>
  Schema.optional(schema.annotate({ description }));

const ProgressTool = Tool.make(PROGRESS_TOOL_NAME, {
  description: [
    "Long work as the user sees it on Home and their phone: what is in flight, how far along, when it will be done. Boops lists work past two minutes by itself: your turns, helpers, routines, awaited commands, and threads you start on a connected T3 server. It keeps those current and closes them.",
    "post: add an item, or update one by key; fields you leave out stay. Point it at running work with taskId or threadId and Boops tracks it. For anything else, wherever it runs, give a check, or have your program write the status file post returns. Only what neither can see is yours to update, and to close with done, failed or stopped.",
    "list: your items. remove: take items off by key.",
  ].join(" "),
  parameters: Schema.Struct({
    action: Schema.Literals(["post", "list", "remove"]),
    key: described(
      ProgressKey,
      "post: your id for it. A helper leaves it out to report on its own task.",
    ),
    title: described(ProgressTitle, "What it is, in the user's words. Needed for a new item."),
    state: described(
      ProgressState,
      "Default working. waiting: on something else. needs-you: on the user, with what you need as the note; also after a failure only they can fix. Set it back once they answer.",
    ),
    note: described(ProgressNote, "Where it stands in one plain line; when it ends, the result."),
    choices: described(ProgressChoices, "With needs-you: up to 6 likely answers to tap."),
    steps: described(ProgressSteps, `Up to ${PROGRESS_MAX_STEPS} short step names, in order.`),
    step: described(Schema.Int, "The current step, from 1."),
    done: described(Schema.Finite, "With total: 12 of 40. For a percent, total 100."),
    total: Schema.optional(Schema.Finite),
    eta: described(
      Schema.String,
      "ISO with offset. Boops guesses from done and total if left out.",
    ),
    taskId: described(Schema.String, "The delegate_task or background command that does the work."),
    threadId: described(Schema.String, "The thread that does the work."),
    server: described(
      Schema.String,
      "With threadId, when a connected T3 server runs it: the <server> in mcp__<server>__t3_thread_launch.",
    ),
    check: described(
      Schema.Struct({
        command: ProgressCheck.fields.command.annotate({
          description:
            'Shell command, run in your home folder within 30 seconds, that only reads and prints one JSON object: {"state":"working","note":"Building"}. state: working, waiting, needs-you, done, failed or stopped; optional note, done, total, step, eta. It must print done or failed once the work ends.',
        }),
        everyMinutes: Schema.optional(
          ProgressCheck.fields.everyMinutes.annotate({
            description: "Default 5. Match how fast the work moves.",
          }),
        ),
        tool: Schema.optional(
          Schema.Struct({
            server: Schema.String,
            name: Schema.String,
            arguments: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
          }).annotate({
            description:
              "A connector's read-only tool, when no command reaches the work: the <server> and <name> in mcp__<server>__<name>. The command gets its JSON result on stdin.",
          }),
        ),
      }),
      "How Boops sees work outside it: a CI run, a remote job, a parcel. Post runs it once, then Boops does with no turn spent, closes the item, and wakes you when it ends or needs you. Needs full access.",
    ),
    keys: described(Schema.Array(ProgressKey), "remove"),
  }),
  success: Schema.Struct({
    items: Schema.optional(Schema.Array(ProgressItem)),
    statusFile: Schema.optional(Schema.String),
    message: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Progress.Progress,
    ProgressChecks.ProgressChecks,
  ],
})
  .annotate(Tool.Title, "Work in progress")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const ProgressToolkit = Toolkit.make(ProgressTool);
