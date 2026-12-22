import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId, type HomeFeedCard, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { HomeAskCard } from "./HomeAskCard";
import type { LineBot } from "./useHomeBriefing";

const environmentId = EnvironmentId.make("env");

function asking(id: string, options: ReadonlyArray<string>): LineBot {
  const projectId = ProjectId.make(id);
  const at = "2026-01-01T00:00:00.000Z";
  return {
    key: `env:${id}`,
    bot: { key: `env:${id}`, environmentId, projectId, name: id, avatar: null } as BotRow,
    asks: [
      {
        type: "card",
        key: `env:${id}-card`,
        entry: {
          environmentId,
          canAct: true,
          card: {
            id: `${id}-card`,
            projectId,
            priority: "normal",
            content: { type: "question", title: `${id} asks`, options, allowText: true },
            response: null,
            createdAt: at,
            updatedAt: at,
          } as unknown as HomeFeedCard,
        },
      },
    ],
  };
}

it("answers with number keys, except while something is being typed", async () => {
  const onAnswer = vi.fn();
  const onPass = vi.fn();
  await using screen = await render(
    <HomeAskCard
      order={[asking("Laci", ["Fish", "Goose"]), asking("Picasso", [])]}
      answering={null}
      actions={{ update: async () => true, hide: async () => {}, openBot: () => {} }}
      onAnswer={onAnswer}
      onOpen={() => {}}
      onPass={onPass}
    />,
  );

  await userEvent.keyboard("2");
  expect(onAnswer.mock.lastCall?.slice(1)).toEqual([{ type: "answer", text: "Goose" }, "Goose"]);
  await userEvent.keyboard("{ArrowRight}");
  expect(onPass).toHaveBeenCalledOnce();

  // The key after the last option opens the answer field, where digits are text.
  onAnswer.mockClear();
  await userEvent.keyboard("3");
  await userEvent.type(screen.getByRole("textbox", { name: "Your answer" }), "1 goose");
  expect(onAnswer).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(onAnswer.mock.lastCall?.[2]).toBe("1 goose");
});
