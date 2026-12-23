/**
 * Runs a bot's check on work Boops cannot see: a command that prints where the work stands. The
 * same few fields come from an item's status file, so a program can report either way.
 */
import { ProgressError, type ProjectId, type ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Connectors from "../connectors/Connectors.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import {
  type ProgressCheck,
  type ProgressReport,
  readStatus,
  STATUS_MAX_BYTES,
} from "./progressRules.ts";

const CHECK_TIMEOUT = "30 seconds";
const OUTPUT_MAX_BYTES = 256 * 1024;

const failed = (message: string) => new ProgressError({ message });

export class ProgressChecks extends Context.Service<
  ProgressChecks,
  {
    /** One look, from the bot's home folder and with the connectors `threadId` has. */
    readonly run: (input: {
      readonly check: ProgressCheck;
      readonly threadId: ThreadId;
      readonly projectId: ProjectId;
    }) => Effect.Effect<
      { readonly output: string; readonly report: ProgressReport },
      ProgressError
    >;
  }
>()("boops/progress/ProgressChecks") {}

const make = Effect.gen(function* () {
  const connectors = yield* Connectors.Connectors;
  const processes = yield* ProcessRunner.ProcessRunner;
  const projects = yield* ProjectService.ProjectService;

  const run: ProgressChecks["Service"]["run"] = Effect.fn("ProgressChecks.run")(function* (input) {
    const { command, tool } = input.check;
    const bot = yield* projects
      .getShell(input.projectId)
      .pipe(Effect.mapError(() => failed("Could not read the bot.")));
    if (Option.isNone(bot)) return yield* failed("This bot is gone.");
    const result =
      tool === undefined
        ? ""
        : yield* connectors
            .callTools({ threadId: input.threadId, serverName: tool.server }, (call) =>
              call({ name: tool.name, arguments: tool.arguments }),
            )
            .pipe(
              Effect.mapError((error) =>
                failed(
                  `Could not call ${tool.name} on ${tool.server}: ${error.detail ?? error.reason}.`,
                ),
              ),
              Effect.map((value) => JSON.stringify(value)),
            );
    if (result === "null") return yield* failed(`${tool?.name} returned an error or no JSON.`);
    const ran = yield* processes
      .run({
        command: "sh",
        args: ["-c", command],
        cwd: bot.value.workspaceRoot,
        // Closed at once without a tool, so a command that reads it cannot hang.
        stdin: result,
        timeout: CHECK_TIMEOUT,
        maxOutputBytes: OUTPUT_MAX_BYTES,
        outputMode: "truncate",
      })
      .pipe(
        Effect.mapError((error) =>
          failed(
            error._tag === "ProcessTimeoutError"
              ? `The command took longer than ${CHECK_TIMEOUT}.`
              : "The command could not run.",
          ),
        ),
      );
    if (ran.code !== 0) {
      const said = (ran.stderr.trim() || ran.stdout.trim()).slice(-300);
      return yield* failed(`The command failed with code ${ran.code}${said && `: ${said}`}`);
    }
    const output = ran.stdout.trim();
    const report = output.length > STATUS_MAX_BYTES ? null : readStatus(output);
    if (report === null || Object.keys(report).length === 0) {
      return yield* failed(
        `The command must print one JSON object such as {"state":"working","note":"Building"}, with state working, waiting, needs-you, done, failed or stopped. It printed: ${output.slice(0, 200) || "nothing"}`,
      );
    }
    return { output, report };
  });

  return ProgressChecks.of({ run });
});

export const layer = Layer.effect(ProgressChecks, make);
