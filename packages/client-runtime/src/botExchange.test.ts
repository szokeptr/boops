import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";
import { describe, expect, it } from "vite-plus/test";

import {
  type BotExchangePeer,
  botExchangeVerb,
  resolveSentBotMessage,
  withBotExchangePeer,
} from "./botExchange.ts";

// Clients get a tool's result only as the server trims it.
const call = (input: object, output?: unknown, status = "completed") =>
  resolveSentBotMessage(
    {
      toolName: "mcp__boops__message_bot",
      input,
      output: output === undefined ? undefined : compactDynamicToolOutput(output),
      status,
    },
    "parent" as never,
  );
const input = { projectId: "pace", message: "hi" };
const to = { name: "Pace", environmentId: "server", machine: "Server" };
const text = (value: object) => [{ type: "text", text: JSON.stringify(value) }];

describe("a message to another bot", () => {
  it("names the bot and its machine from the result, and says how it went", () => {
    const pace: BotExchangePeer = {
      name: null,
      projectId: "pace" as never,
      environmentId: null,
    };
    const remote = { ...pace, name: "Pace", environmentId: "server" };
    expect(
      [
        call(input, undefined, "running"),
        call({ ...input, environmentId: "server" }, undefined, "running"),
        call(input, text({ delivery: "started" })),
        call(input, text({ delivery: "queued", to })),
        call(input, text({ delivery: "waiting", to, note: "Server is offline." })),
        call(input, text({ _tag: "OrchestratorMcpFailure", code: "x", message: "no" })),
        call(input, undefined, "interrupted"),
      ].map((sent) => [sent?.to, sent?.status]),
    ).toEqual([
      [pace, "sending"],
      [{ ...pace, environmentId: "server" }, "sending"],
      [pace, "sent"],
      [remote, "sent"],
      [remote, "waiting"],
      [pace, "failed"],
      [pace, "stopped"],
    ]);
  });

  it("is a talk once the other bot has answered, and not when it never arrived", () => {
    const sent = (status: "sent" | "waiting") => ({ kind: "sent", status }) as const;
    const from = (undelivered?: boolean) =>
      ({
        kind: "message",
        message: {
          role: "user",
          context: {
            bot: {
              projectId: "pace" as never,
              name: "Pace",
              relation: "peer",
              ...(undelivered === undefined ? {} : { undelivered }),
            },
          },
        },
      }) as const;
    expect(
      [[sent("waiting")], [sent("waiting"), from(true)], [sent("sent"), from()]].map(
        botExchangeVerb,
      ),
    ).toEqual(["Left a message for", "Couldn't message", "Talked with"]);
  });

  it("keeps one peer per bot and learns its name", () => {
    const unnamed = { name: null, projectId: "pace" as never, environmentId: null };
    const named = { ...unnamed, name: "Pace" };
    expect(withBotExchangePeer([unnamed], named)).toEqual([named]);
    expect(withBotExchangePeer([named], unnamed)).toEqual([named]);
  });
});
