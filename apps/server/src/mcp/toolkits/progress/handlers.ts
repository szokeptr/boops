import {
  isProgressOpen,
  NodeId,
  type OrchestrationV2ThreadShell,
  OrchestratorMcpFailure,
  type ProgressFollows,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Progress from "../../../progress/Progress.ts";
import * as ProgressChecks from "../../../progress/ProgressChecks.ts";
import { assertNotLinked } from "../../linkOrigin.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { assertFullAccess, loadCaller } from "../../threadAccess.ts";
import { ProgressToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

/** The work the ids name, as Boops can follow it. */
const followsOf = Effect.fnUntraced(function* (
  caller: OrchestrationV2ThreadShell,
  input: {
    readonly key?: string | undefined;
    readonly taskId?: string | undefined;
    readonly threadId?: string | undefined;
    readonly server?: string | undefined;
  },
) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  if (input.taskId !== undefined) {
    const taskId = NodeId.make(input.taskId);
    const { subagents } = yield* threads.getThreadRecords(caller.id, ["subagents"], {
      subagentIds: [taskId],
    });
    const helper = subagents.find((task) => task.id === taskId);
    if (helper !== undefined) {
      return { type: "task", taskId, threadId: helper.childThreadId } satisfies ProgressFollows;
    }
    if (caller.pendingBackgroundTasks?.some((task) => task.taskId === input.taskId)) {
      return {
        type: "background",
        threadId: caller.id,
        taskId: input.taskId,
      } satisfies ProgressFollows;
    }
    return yield* invalid(
      `This thread started no task ${input.taskId}. Pass the taskId delegate_task or the command returned, or leave it out and report yourself.`,
    );
  }
  if (input.threadId !== undefined) {
    const threadId = ThreadId.make(input.threadId);
    const items = yield* (yield* Progress.Progress).listForBot(caller.projectId);
    const known = items.find(
      ({ follows }) => follows?.type === "remote-thread" && follows.threadId === threadId,
    );
    if (known?.follows) return known.follows;
    if (input.server !== undefined) {
      return { type: "remote-thread", server: input.server, threadId } satisfies ProgressFollows;
    }
    const shell = yield* threads.getThreadShell(threadId);
    if (shell !== null && shell.deletedAt === null && shell.projectId === caller.projectId) {
      return { type: "thread", threadId } satisfies ProgressFollows;
    }
    return yield* invalid(
      `You have no thread ${threadId} here. When a connected T3 server runs it, pass that server too.`,
    );
  }
  return input.key === undefined &&
    caller.lineage.relationshipToParent === "subagent" &&
    caller.forkedFrom?.type === "node"
    ? ({
        type: "task",
        taskId: caller.forkedFrom.nodeId,
        threadId: caller.id,
      } satisfies ProgressFollows)
    : undefined;
});

export const layer = McpToolAccess.toLayer(ProgressToolkit, {
  progress: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, ...rest } = yield* loadCaller();
      yield* assertNotLinked({ caller, ...rest }, "report progress to this machine's user");
      if (caller === undefined) {
        return yield* invalid("Only a bot's own thread can report progress.");
      }
      const { projectId } = caller;
      const progress = yield* Progress.Progress;
      switch (input.action) {
        case "list": {
          const items = yield* progress.listForBot(projectId);
          return {
            items,
            message:
              items.length === 0
                ? "Nothing of yours is in progress."
                : "Boops keeps items with `follows` current. The others only change when you report.",
          };
        }
        case "remove": {
          if (input.keys === undefined || input.keys.length === 0) {
            return yield* invalid("remove needs keys.");
          }
          const removed = yield* progress.remove({ projectId, keys: input.keys });
          return { message: `Removed ${removed} item${removed === 1 ? "" : "s"}.` };
        }
        case "post": {
          const { key, title, state, note, choices, steps, step, done, total, eta } = input;
          if (eta !== undefined && Option.isNone(DateTime.make(eta))) {
            return yield* invalid("eta must be an ISO time with an offset.");
          }
          if (step !== undefined && step < 1) return yield* invalid("step counts from 1.");
          if (input.check && (input.taskId ?? input.threadId) !== undefined) {
            return yield* invalid("Pass check, or the taskId or threadId Boops follows by itself.");
          }
          const follows = yield* followsOf(caller, input);
          const check = input.check && {
            command: input.check.command,
            everyMinutes: input.check.everyMinutes ?? 5,
            ...(input.check.tool && {
              tool: { ...input.check.tool, arguments: input.check.tool.arguments ?? {} },
            }),
          };
          if (check !== undefined) {
            yield* assertFullAccess(
              { caller, ...rest },
              "A check runs with nobody there to approve it, so it needs full access. Leave it out and update the item yourself.",
            );
          }
          // Run before anything is posted, so a check that cannot work is fixed now.
          const seen =
            check &&
            (yield* (yield* ProgressChecks.ProgressChecks).run({
              check,
              threadId: caller.id,
              projectId,
            }));
          const helperTitle =
            follows?.type === "task" && follows.threadId === caller.id ? caller.title : undefined;
          const { item, statusFile } = yield* progress.report({
            projectId,
            originThreadId: caller.id,
            key,
            follows,
            check: check && seen && { ...check, last: seen.output },
            report: {
              title: title ?? undefined,
              state: state ?? seen?.report.state,
              note: note ?? seen?.report.note,
              choices,
              steps,
              step: step ?? seen?.report.step,
              done: done ?? seen?.report.done,
              total: total ?? seen?.report.total,
              eta: eta ?? seen?.report.eta,
            },
            fallbackTitle: helperTitle,
          });
          if (!isProgressOpen(item.state)) {
            return { message: `Closed "${item.key}" as ${item.state}.` };
          }
          if (check !== undefined) {
            return {
              message: `The user sees "${item.key}". The check works: it printed ${seen?.output}. Boops runs it every ${check.everyMinutes} min, closes the item when it says so, and wakes you then or when it needs you. End your turn; never wait for it. Don't mention any of this unless asked.`,
            };
          }
          return {
            ...(statusFile === null ? {} : { statusFile }),
            message:
              statusFile === null
                ? `The user sees "${item.key}". Boops keeps it current and closes it when that work ends. Don't mention it unless asked.`
                : `The user sees "${item.key}". Only you report on it: close it when it ends. If a program does the work, it can report instead: have it write JSON such as {"done":12,"total":40} to statusFile whenever that changes, and {"state":"done","note":"…"} or failed at the end. It takes done, total, step, note, state and eta. Then end your turn; you are woken when it reports the end, so never wait for it. Don't mention any of this unless asked.`,
          };
        }
      }
    }).pipe(
      Effect.mapError((error) =>
        error._tag === "OrchestratorMcpFailure"
          ? error
          : new OrchestratorMcpFailure({
              code: error._tag === "ProgressError" ? "invalid_request" : "orchestration_error",
              message: error.message,
            }),
      ),
    ),
  ),
});
