import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { botAvatarFileName } from "../bots/botAvatarImage";
import { planShareSuggestions, type ShareSuggestionLog } from "./shareSuggestionPlan";

const laptop = EnvironmentId.make("laptop");
const lastActivityAt = "2026-12-20T10:00:00.000Z";
const chattedAt = Date.parse(lastActivityAt);

type PlanInput = Parameters<typeof planShareSuggestions>[0];

function bot(id: string, extra: Partial<PlanInput["bots"][number]> = {}) {
  return {
    key: `${laptop}:${id}`,
    environmentId: laptop,
    projectId: ProjectId.make(id),
    name: id,
    mainThreadId: ThreadId.make(`thread-${id}`),
    lastActivityAt,
    lastMessagePreview: "Hello",
    ...extra,
  };
}

const looks = (...ids: ReadonlyArray<string>) =>
  Object.fromEntries(
    ids.map((id) => [
      botAvatarFileName(laptop, id),
      { signature: `look-${id}`, environmentId: laptop },
    ]),
  );

const told = (id: string): ShareSuggestionLog => ({
  [`${laptop}:${id}`]: {
    environmentId: laptop,
    name: id,
    avatar: `look-${id}`,
    sentAt: chattedAt,
  },
});

function plan(input: Partial<PlanInput>) {
  return planShareSuggestions({
    bots: [],
    archivedBotKeys: new Set(),
    log: {},
    avatars: {},
    messagedAt: new Map(),
    pairedEnvironmentIds: new Set([laptop]),
    isLive: () => false,
    ...input,
  });
}

describe("planShareSuggestions", () => {
  it("suggests bots you have chatted with, once their picture exists", () => {
    const { donate } = plan({
      bots: [bot("pip"), bot("undrawn"), bot("silent", { lastMessagePreview: null })],
      avatars: looks("pip", "silent"),
    });
    expect(donate).toEqual([
      {
        id: "laptop:pip",
        avatarFileName: botAvatarFileName(laptop, "pip"),
        replaces: false,
        entry: { environmentId: laptop, name: "pip", avatar: "look-pip", sentAt: chattedAt },
      },
    ]);
  });

  it("tells iOS about each new message once", () => {
    const input = { bots: [bot("pip")], avatars: looks("pip"), log: told("pip") };
    expect(plan(input).donate).toEqual([]);
    const messagedAt = new Map([["laptop:pip", chattedAt + 1]]);
    const { donate } = plan({ ...input, messagedAt });
    expect(donate).toMatchObject([{ replaces: false, entry: { sentAt: chattedAt + 1 } }]);
    const log = { [donate[0]!.id]: donate[0]!.entry };
    expect(plan({ ...input, messagedAt, log }).donate).toEqual([]);
  });

  it.each([
    ["a new name", { bots: [bot("pip", { name: "Pippa" })], avatars: looks("pip") }],
    [
      "a new look",
      {
        bots: [bot("pip")],
        avatars: {
          [botAvatarFileName(laptop, "pip")]: { signature: "hat", environmentId: laptop },
        },
      },
    ],
  ])("replaces the suggestion for %s, keeping its place in time", (_change, input) => {
    expect(plan({ ...input, log: told("pip") }).donate).toMatchObject([
      { replaces: true, entry: { sentAt: chattedAt } },
    ]);
  });

  it.each<[string, Partial<PlanInput>, boolean]>([
    ["archived", { archivedBotKeys: new Set(["laptop:pip"]) }, true],
    ["deleted on a connected machine", { isLive: () => true }, true],
    ["on an unpaired machine, as after signing out", { pairedEnvironmentIds: new Set() }, true],
    ["missing while its machine is offline", {}, false],
    ["missing before the machines are read", { pairedEnvironmentIds: null }, false],
  ])("handles a bot %s", (_state, input, removed) => {
    expect(plan({ ...input, log: told("pip") }).remove).toEqual(removed ? ["laptop:pip"] : []);
  });
});
