import type { ProgressEntry } from "@t3tools/client-runtime/state/progress";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "../../../index.css";

import { act, fakeTimers, render } from "../../../../test/render";

const state = vi.hoisted(() => ({ progress: [] as ReadonlyArray<ProgressEntry> }));

vi.mock("../../../state/progress", () => ({
  useProgress: () => state.progress,
  useHideProgress: () => () => undefined,
  useAnswerProgress: () => () => undefined,
}));

import { ComposerPill, type ComposerPillProps } from "./ComposerPill";
import { publishDictation } from "./dictationStore";
import { useFrontRequest } from "./useFrontRequest";

const NOTHING = {
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make("thread"),
  threadKey: "env:thread",
  threadRef: null,
  project: null,
  isBot: false,
  draftKey: "draft",
  work: {
    startedAt: null,
    runId: null,
    items: [],
    working: false,
    waiting: false,
    compacting: false,
    startingLabel: null,
    completedAt: null,
  },
  approval: null,
  question: null,
  front: null,
  onFront: () => undefined,
  onOpenThread: () => undefined,
  unseenAsk: null,
  notices: [],
  stopping: null,
  childInput: null,
  background: null,
  lifecycle: null,
  goal: null,
  syncPhase: null,
  scroll: null,
} satisfies ComposerPillProps;

const running = (item: Record<string, unknown>) =>
  [
    { item: { id: "item", runId: "run", status: "running", title: null, ...item } },
  ] as unknown as ReadonlyArray<ThreadStructureVisibleTurnItem>;

const working = (item: Record<string, unknown>): ComposerPillProps["work"] => ({
  ...NOTHING.work,
  startedAt: "2026-12-24T00:00:00.000Z",
  runId: "run",
  items: running(item),
  working: true,
});

const RECONNECTING = {
  id: "environment-unavailable:env",
  variant: "warning",
  group: "environment",
  icon: null,
  title: "Laptop is reconnecting",
  description: "Laptop did not answer",
  actions: <button type="button">Retry now</button>,
} as const;

const FILM = {
  environmentId: NOTHING.environmentId,
  canAct: true,
  item: {
    id: "film",
    projectId: "bot",
    conversationId: NOTHING.threadId,
    title: "Render the film",
    state: "working",
    note: null,
    choices: [],
    steps: [],
    step: null,
    count: { done: 14, total: 40 },
    eta: null,
    firstEta: null,
    follows: { type: "script" },
    startedAt: "2026-12-24T00:00:00.000Z",
    activeAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    endedAt: null,
  },
} as unknown as ProgressEntry;
const BOT = { id: "bot", title: "Scout", avatar: null } as unknown as ComposerPillProps["project"];

function setup() {
  state.progress = [];
  publishDictation("draft", null);
}

const pill = (overrides: Partial<ComposerPillProps> = {}) => (
  <>
    <div data-testid="elsewhere" className="absolute top-0 size-10" />
    <div data-chat-composer-overlay="true" className="absolute inset-x-0 bottom-0">
      <div aria-hidden className="pill-room" />
      <div data-testid="composer" className="relative mx-auto h-11 w-160">
        <ComposerPill {...NOTHING} {...overrides} />
      </div>
    </div>
  </>
);

it("says one thing at a time and keeps the rest in its card", async () => {
  setup();
  state.progress = [FILM];
  await using screen = await render(pill());
  const frame = () => screen.container.querySelector<HTMLElement>("[data-pill]");
  expect(frame()).toBeNull();

  const work = working({ type: "command_execution", input: "npm run test:charts" });
  await screen.rerender(pill({ work }));
  await expect.element(screen.getByText("Working")).toBeVisible();
  expect(frame()?.dataset.pill).toBe("working");

  // Without the machine nothing below can be trusted, so it takes the pill.
  await screen.rerender(pill({ work, project: BOT, notices: [RECONNECTING] }));
  await expect.element(screen.getByText("Laptop is reconnecting").first()).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Retry now" })).toBeVisible();
  await expect.element(screen.getByText("Working")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /Laptop is reconnecting/ }).click();
  await expect.element(screen.getByText("Working")).toBeVisible();
  await expect.element(screen.getByText("Render the film")).toBeVisible();

  publishDictation("draft", {
    phase: "transcribing",
    error: null,
    errorAction: null,
    startedAt: null,
    stream: null,
    start: () => undefined,
    cancel: () => undefined,
  });
  await expect.element(screen.getByText("Transcribing…").first()).toBeVisible();
  publishDictation("draft", null);
  await screen.rerender(pill());
  await vi.waitFor(() => expect(frame()).toBeNull());
});

it("opens on request, and closes on Escape or a press elsewhere", async () => {
  setup();
  const work = working({ type: "command_execution", input: "npm run test:charts" });
  await using screen = await render(pill({ work }));
  // The label turns into the step once that has lasted.
  const face = screen.getByRole("button", { name: /Working|Running npm/ });
  const command = screen.getByText("npm run test:charts");
  await expect.element(command).not.toBeInTheDocument();
  await face.click();
  await expect.element(command).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(command).not.toBeInTheDocument();
  // The pointer still rests on the pill; only its return may open the card again.
  await screen.getByTestId("composer").hover();
  await face.hover();
  await expect.element(command).toBeVisible();
  await screen.getByTestId("composer").hover();
  await expect.element(command).not.toBeInTheDocument();
  await face.click();
  await expect.element(command).toBeVisible();
  await screen.getByTestId("composer").click();
  await expect.element(command).not.toBeInTheDocument();
});

it("lists work in progress once, also behind something else", async () => {
  setup();
  state.progress = [FILM];
  await using screen = await render(pill({ project: BOT, notices: [RECONNECTING] }));
  await screen.getByRole("button", { name: /Laptop is reconnecting/ }).click();
  // Strict locators fail on a second match.
  await expect.element(screen.getByText("Render the film")).toBeVisible();
});

it("does not open what takes over under a resting pointer", async () => {
  setup();
  await using screen = await render(pill({ notices: [RECONNECTING] }));
  await screen.getByText("Laptop is reconnecting").first().hover();
  await expect.element(screen.getByText("Laptop did not answer").last()).toBeVisible();
  const work = working({ type: "command_execution", input: "npm run test:charts" });
  await screen.rerender(pill({ work }));
  await expect.element(screen.getByText("Working")).toBeVisible();
  await expect.element(screen.getByText("npm run test:charts")).not.toBeInTheDocument();
});

it("opens an approval by itself, keeps it open, and makes room for it", async () => {
  setup();
  const onRespond = vi.fn(async () => undefined);
  const requestId = RuntimeRequestId.make("approval");
  const approval = (isResponding: boolean): ComposerPillProps["approval"] => ({
    request: {
      requestId,
      requestKind: "command",
      createdAt: "2026-12-24T00:00:00.000Z",
      detail: "npm run db:reset -- --env test",
      responseCapability: "live",
    },
    waiting: 1,
    disabled: false,
    isResponding,
    cwd: undefined,
    onRespond,
  });
  const waiting = { ...working({ type: "approval_request" }), waiting: true };
  await using screen = await render(pill({ approval: approval(false), work: waiting }));
  const overlay = screen.container.querySelector<HTMLElement>("[data-chat-composer-overlay]")!;
  const command = screen.getByText("npm run db:reset -- --env test");
  const face = screen.getByRole("button", { name: /wants to run a command/ });
  await expect.element(command).toBeVisible();
  const roomy = overlay.offsetHeight;

  // A press elsewhere, such as in the conversation, never hides what waits for an answer.
  await screen.getByTestId("composer").click();
  await expect.element(command).toBeVisible();
  await face.click();
  await expect.element(command).not.toBeInTheDocument();
  await vi.waitFor(() => expect(overlay.offsetHeight).toBeLessThan(roomy));
  // Closed by hand it stays closed, also once the pointer has left and come back.
  {
    using _timers = fakeTimers();
    await screen.getByTestId("elsewhere").hover();
    await act(() => vi.advanceTimersByTime(1_000));
    await face.hover();
    await act(() => vi.advanceTimersByTime(1_000));
  }
  await expect.element(command).not.toBeInTheDocument();
  await face.click();
  await expect.element(command).toBeVisible();

  const decline = screen.getByRole("button", { name: "Decline", exact: true });
  await decline.click();
  expect(onRespond).toHaveBeenLastCalledWith(requestId, "decline");
  await screen.rerender(pill({ approval: approval(true), work: waiting }));
  await expect.element(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
});

/** The pill as its conversation drives it: whichever request came first stays in front. */
function Asking(props: Pick<ComposerPillProps, "approval" | "question">) {
  const { approval, question } = props;
  const [front, onFront] = useFrontRequest([
    ...(approval ? [approval.request.requestId] : []),
    ...(question ? [question.prompt.requestId] : []),
  ]);
  return pill({ approval, question, front, onFront });
}

it("asks one thing at a time, and changes it only when the user does", async () => {
  setup();
  const onToggleOption = vi.fn();
  const question = {
    prompt: {
      requestId: RuntimeRequestId.make("question"),
      createdAt: "2026-12-24T00:00:00.000Z",
      questions: [
        {
          id: "city",
          header: "City",
          question: "Which city?",
          options: [{ label: "Vienna", description: "Vienna" }],
          multiSelect: false,
        },
      ],
      responseCapability: "live",
      dismissible: false,
    },
    threadRef: { environmentId: NOTHING.environmentId, threadId: NOTHING.threadId },
    disabled: false,
    isResponding: false,
    answers: {},
    questionIndex: 0,
    onToggleOption,
    onAdvance: () => undefined,
    onBack: () => undefined,
    onDismiss: () => undefined,
    onChangeCustomAnswer: () => undefined,
  } satisfies ComposerPillProps["question"];
  const approval = {
    request: {
      requestId: RuntimeRequestId.make("approval"),
      requestKind: "command",
      createdAt: "2026-12-24T00:00:00.000Z",
      detail: "npm run db:reset",
      responseCapability: "live",
    },
    waiting: 1,
    disabled: false,
    isResponding: false,
    cwd: undefined,
    onRespond: async () => undefined,
  } satisfies ComposerPillProps["approval"];
  await using screen = await render(<Asking approval={null} question={question} />);
  const command = screen.getByText("npm run db:reset");
  await screen.getByRole("button", { name: "Something else" }).click();
  const field = screen.getByRole("textbox", { name: "Your answer" });
  await expect.element(field).toHaveFocus();

  // An approval presses more, but it must not take the place of an answer being written.
  await screen.rerender(<Asking approval={approval} question={question} />);
  const waiting = screen.getByRole("button", { name: "The agent wants to run a command" });
  await expect.element(waiting).toBeVisible();
  await expect.element(field).toHaveFocus();
  await expect.element(command).not.toBeInTheDocument();
  // Nor does speaking hide the question it may be the answer to.
  await act(() =>
    publishDictation("draft", {
      phase: "transcribing",
      error: null,
      errorAction: null,
      startedAt: null,
      stream: null,
      start: () => undefined,
      cancel: () => undefined,
    }),
  );
  await expect.element(screen.getByText("Transcribing…").first()).toBeVisible();
  await expect.element(field).toHaveFocus();
  await act(() => publishDictation("draft", null));

  await screen.getByRole("button", { name: "Vienna" }).click();
  expect(onToggleOption).toHaveBeenCalledWith("city", "Vienna");
  await waiting.click();
  await expect.element(command).toBeVisible();
  await screen.getByRole("button", { name: "The agent has a question" }).click();
  await expect.element(command).not.toBeInTheDocument();
  await screen.rerender(<Asking approval={approval} question={null} />);
  await expect.element(command).toBeVisible();
});

it("comes and goes without changing the height its conversation is laid out against", async () => {
  setup();
  await using screen = await render(pill());
  const overlay = screen.container.querySelector<HTMLElement>("[data-chat-composer-overlay]")!;
  const resting = overlay.offsetHeight;
  await screen.rerender(pill({ notices: [RECONNECTING] }));
  await expect.element(screen.getByText("Laptop is reconnecting").first()).toBeVisible();
  expect(overlay.offsetHeight).toBe(resting);
  await screen.getByRole("button", { name: /Laptop is reconnecting/ }).click();
  await expect.element(screen.getByText("Laptop did not answer").last()).toBeVisible();
  expect(overlay.offsetHeight).toBe(resting);
});
