import type {
  ChildThreadApproval,
  ChildThreadQuestion,
} from "@t3tools/client-runtime/state/thread-requests";
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../../test/render";

const state = vi.hoisted(() => ({ respond: vi.fn() }));

vi.mock(import("../../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
}));
vi.mock("../../../state/use-atom-command", () => ({ useAtomCommand: () => state.respond }));

import { HelperApproval, HelperQuestion } from "./HelperAsk";

const thread = {
  environmentId: EnvironmentId.make("child-env"),
  threadId: ThreadId.make("child"),
};
const child = { thread, title: "Compile task", sideChat: false };

function setup() {
  state.respond.mockReset();
  state.respond
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Child environment offline"))))
    .mockResolvedValueOnce(AsyncResult.success(undefined));
}

it("shows a failed decision and clears the error when the user retries", async () => {
  setup();
  const entry: ChildThreadApproval = {
    ...child,
    approval: {
      requestId: RuntimeRequestId.make("approval"),
      requestKind: "command",
      detail: "Run compiler",
      createdAt: "2026-11-01T00:00:00.000Z",
      responseCapability: "live",
    },
  };
  await using screen = await render(
    <HelperApproval entry={entry} name="A helper" onOpen={() => undefined} />,
  );
  await screen.getByRole("button", { name: "Approve", exact: true }).click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Child environment offline");
  await screen.getByRole("button", { name: "Approve", exact: true }).click();
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
});

it("answers a helper's questions one by one, in the helper's own thread", async () => {
  setup();
  const city = { id: "city", header: "City", question: "Which city?", multiSelect: false };
  const entry: ChildThreadQuestion = {
    ...child,
    question: {
      requestId: RuntimeRequestId.make("question"),
      createdAt: "2026-11-01T00:00:00.000Z",
      questions: [
        {
          ...city,
          options: [
            { label: "Budapest", description: "Budapest" },
            { label: "Vienna", description: "Vienna" },
          ],
        },
        { ...city, id: "name", question: "What should I call it?", options: [] },
      ],
      responseCapability: "live",
      dismissible: false,
    },
  };
  await using screen = await render(
    <HelperQuestion entry={entry} accent={null} onOpen={() => undefined} />,
  );
  await screen.getByRole("button", { name: "Budapest" }).click();
  await expect.element(screen.getByText("What should I call it?")).toBeVisible();
  await screen.getByRole("button", { name: "Previous question" }).click();
  await screen.getByRole("button", { name: "Vienna" }).click();
  await expect.element(screen.getByText("What should I call it?")).toBeVisible();
  const send = screen.getByRole("button", { name: "Send" });
  await expect.element(send).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox", { name: "Your answer" }), "Rain or shine");
  await send.click();
  const sent = {
    environmentId: thread.environmentId,
    input: {
      threadId: thread.threadId,
      requestId: "question",
      answers: { city: "Vienna", name: "Rain or shine" },
    },
  };
  expect(state.respond).toHaveBeenLastCalledWith(sent);
  // A failed send keeps the answers, ready to send again.
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Child environment offline");
  await send.click();
  expect(state.respond).toHaveBeenCalledTimes(2);
  expect(state.respond).toHaveBeenLastCalledWith(sent);
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
});
