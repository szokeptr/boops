import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProgressKey,
  ProviderInstanceId,
  type RuntimeMode,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Progress from "../../../progress/Progress.ts";
import * as ProgressChecks from "../../../progress/ProgressChecks.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as ProgressHandlers from "./handlers.ts";
import { ProgressToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:progress");

/** Posts one checked item from a thread in this mode; returns the answer and what was done. */
const post = (runtimeMode: RuntimeMode, printed: string) =>
  Effect.gen(function* () {
    const ran: Array<string> = [];
    const reported: Array<Parameters<Progress.Progress["Service"]["report"]>[0]> = [];
    const layerDependencies = Layer.mergeAll(
      ThreadCommandExecutor.layer,
      Layer.succeed(McpInvocationContext.McpInvocationContext, {
        environmentId: EnvironmentId.make("environment:progress"),
        requestNamespace: "provider:progress",
        thread: {
          threadId,
          providerSessionId: "provider:progress",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
        capabilities: new Set(["orchestration" as const]),
        issuedAt: 0,
      }),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadShell: () => Effect.succeed(liveThreadShell(threadId, { runtimeMode })),
      }),
      Layer.mock(Progress.Progress)({
        report: (input) =>
          Effect.sync(() => {
            reported.push(input);
            const state = input.report.state ?? "working";
            return { item: { key: input.key, state }, statusFile: null } as never;
          }),
      }),
      Layer.mock(ProgressChecks.ProgressChecks)({
        run: ({ check }) =>
          Effect.sync(() => {
            ran.push(check.command);
            return { output: printed, report: JSON.parse(printed) };
          }),
      }),
    );
    const results = yield* Effect.flatMap(ProgressToolkit, (toolkit) =>
      toolkit
        .handle("progress", {
          action: "post",
          key: ProgressKey.make("release"),
          title: "Release build",
          check: { command: "./build-status" },
        })
        .pipe(Stream.unwrap, Stream.runCollect),
    ).pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(ProgressHandlers.layer).pipe(
          Layer.provideMerge(layerDependencies),
        ),
      ),
    );
    return { result: results.at(-1)?.result, ran, reported };
  });

it.effect("runs a bot's check only when the bot needs no approval for commands", () =>
  Effect.gen(function* () {
    for (const mode of ["approval-required", "auto-accept-edits", "auto"] as const) {
      const { result, ran, reported } = yield* post(mode, "{}");
      expect(result).toMatchObject({ code: "capability_denied" });
      expect([ran, reported]).toEqual([[], []]);
    }
    const { ran, reported } = yield* post("full-access", '{"state":"working","note":"Compiling"}');
    expect(ran).toEqual(["./build-status"]);
    expect(reported[0]).toMatchObject({
      check: { command: "./build-status", everyMinutes: 5 },
      report: { state: "working", note: "Compiling" },
    });
  }),
);
