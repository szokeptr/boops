import type { ProviderRequestKind } from "@t3tools/contracts";
import { dynamicToolSurface, dynamicToolTitle } from "@t3tools/shared/toolActivity";
import { resolveT3McpToolDefinition } from "@t3tools/shared/t3McpToolPresentation";

import { commandDisplayText, commandProgramName } from "../work-log/commandLabel.ts";
import type { ThreadStructureTurnItem, ThreadStructureVisibleTurnItem } from "./models.ts";
import { formatSubagentDisplayTitle } from "./subagentDisplay.ts";

/** What the pill above the composer can show, most pressing first. */
const PILL_ORDER = [
  // The user is speaking, or just did.
  "voice",
  // Without the machine nothing below can be answered or trusted.
  "connection",
  // The bot stopped and waits for a yes or no, or for an answer.
  "approval",
  "question",
  "stopping",
  "error",
  "limit",
  // Something else that waits for the user: a request out of view, or in a helper's conversation.
  "attention",
  // News about the machine or this conversation, such as a server update.
  "notice",
  "working",
  // A turn that just ended, for a moment.
  "done",
  "syncing",
  "background",
  "progress",
  "lifecycle",
  "goal",
] as const;

export type PillKind = (typeof PILL_ORDER)[number];

/** Settles which state holds the pill. The others stay reachable in its card, in the same order. */
export function arrangePill<A extends { readonly kind: PillKind }>(
  states: ReadonlyArray<A | null>,
): { readonly face: A | null; readonly behind: ReadonlyArray<A> } {
  const [face = null, ...behind] = PILL_ORDER.flatMap((kind) =>
    states.filter((state) => state?.kind === kind),
  ).filter((state) => state !== null);
  return { face, behind };
}

/** An approval or a question: one is open at a time, any other is a row that takes its place. */
export const isRequest = (state: { readonly kind: PillKind }) =>
  state.kind === "approval" || state.kind === "question";

/**
 * Which waiting request is in front: the one already there for as long as it waits, so nothing
 * that arrives takes the place of what the user is answering.
 */
export const stepFrontRequest = (
  front: string | null,
  waiting: ReadonlyArray<string>,
): string | null => (front !== null && waiting.includes(front) ? front : (waiting[0] ?? null));

/**
 * Sets one request apart, whose card is open. It keeps its card under a face that presses more,
 * such as dictation, because the user may be speaking the answer.
 */
export function arrangeRequests<A extends { readonly kind: PillKind; readonly id: string }>(
  { face, behind }: { readonly face: A | null; readonly behind: ReadonlyArray<A> },
  front: string | null,
): { readonly face: A | null; readonly request: A | null; readonly behind: ReadonlyArray<A> } {
  if (face === null) return { face, request: null, behind };
  const states = [face, ...behind];
  const requests = states.filter(isRequest);
  const request = requests.find((state) => state.id === front) ?? requests[0] ?? null;
  const shown = request !== null && isRequest(face) ? request : face;
  return {
    face: shown,
    request,
    // "Done" is a moment's news, not something to open a card for.
    behind: states.filter((state) => state !== shown && state !== request && state.kind !== "done"),
  };
}

/**
 * The question the composer's words answer. It is settled while the composer is empty, when its
 * placeholder says so: a question that arrives mid-sentence does not take the sentence.
 */
export const stepDraftQuestion = (
  settled: string | null,
  input: { readonly draftEmpty: boolean; readonly question: string | null },
): string | null => (input.draftEmpty ? input.question : settled);

/** How the pill moves: quick, with a few percent of overshoot. The web spells the same curve in CSS. */
export const PILL_SPRING = { mass: 1, stiffness: 340, damping: 27 } as const;

/** How long a step has to last before the pill names it. */
const PILL_STEP_DELAY_MS = 1_500;
/** Below this a finished turn leaves without a word. */
export const PILL_DONE_MIN_TURN_MS = 10_000;
/** A turn that ended longer ago than this is over, not just done. */
const PILL_DONE_FRESH_MS = 15_000;
/** How long the pill says a turn is done. */
const PILL_DONE_VISIBLE_MS = 2_600;

export interface TurnAction {
  readonly id: string;
  readonly label: string;
  /** The command it runs, in full. */
  readonly command: string | null;
  readonly running: boolean;
}

export interface TurnWork {
  /** What the bot does at this moment, in a few words; null when nothing says more than "Working". */
  readonly step: string | null;
  /** The newest thing it did or does, so a list of it does not empty between two steps. */
  readonly action: TurnAction | null;
  readonly tasks: {
    readonly done: number;
    readonly total: number;
    readonly current: string;
  } | null;
}

const NO_TURN_WORK: TurnWork = { step: null, action: null, tasks: null };

const baseName = (path: string) => path.split(/[\\/]/u).findLast((part) => part !== "") ?? path;

/** "Get Typical Order" and "COMPOSIO_GET_TOOLS" as a person would write them. */
function sentenceCase(title: string): string {
  const words = title.replaceAll(/[_-]+/gu, " ").trim();
  const [first = "", ...rest] = words;
  const plain = words === words.toUpperCase() || /^(?:\p{Lu}\p{Ll}*\s?)+$/u.test(words);
  return first.toUpperCase() + (plain ? rest.join("").toLowerCase() : rest.join(""));
}

function toolStep(item: Extract<ThreadStructureTurnItem, { type: "dynamic_tool" }>): string | null {
  const definition = resolveT3McpToolDefinition(item.toolName, item.input);
  if (definition !== null) {
    const [, running, , detail] = definition.labels;
    return `${running} ${detail}`;
  }
  if (dynamicToolSurface(item.toolName, item.input) === "computer") return "Using the computer";
  const title = dynamicToolTitle(item.toolName, item.input, item.title) ?? item.title?.trim();
  if (!title) return null;
  const path = /^read\s+(\S.*)$/iu.exec(title)?.[1];
  if (path !== undefined) return `Reading ${baseName(path)}`;
  return sentenceCase(title);
}

/** The running item in a few words, or null when it is not a step, such as a question. */
export function turnItemStep(item: ThreadStructureTurnItem): string | null {
  switch (item.type) {
    case "reasoning":
      return "Thinking";
    case "assistant_message":
      return "Writing";
    case "command_execution":
      return `Running ${commandProgramName(item.input) ?? "a command"}`;
    case "file_change":
      return `Editing ${baseName(item.fileName)}`;
    case "file_search":
      return "Searching files";
    case "web_search":
      return "Searching the web";
    case "subagent":
      return `Waiting for ${formatSubagentDisplayTitle(item.title?.trim() || "a helper")}`;
    case "dynamic_tool":
      return toolStep(item);
    default:
      return null;
  }
}

const PAST_TENSE: ReadonlyArray<readonly [present: RegExp, past: string]> = [
  [/^Running /u, "Ran "],
  [/^Searching /u, "Searched "],
  [/^Editing /u, "Edited "],
  [/^Reading /u, "Read "],
  [/^Waiting for /u, "Heard back from "],
  [/^Using /u, "Used "],
];

const inPast = (label: string) =>
  PAST_TENSE.reduce((text, [present, past]) => text.replace(present, past), label);

function turnAction(item: ThreadStructureTurnItem): TurnAction | null {
  if (item.type === "reasoning" || item.type === "assistant_message") return null;
  const label = turnItemStep(item);
  if (label === null) return null;
  const running = item.status === "running";
  return {
    id: item.id,
    label: running ? label : inPast(label),
    command: item.type === "command_execution" ? commandDisplayText(item.input) : null,
    running,
  };
}

/** What a running turn is doing, for the pill and its card. */
export function deriveTurnWork(
  rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: string | null,
): TurnWork {
  if (runId === null) return NO_TURN_WORK;
  let current: ThreadStructureTurnItem | null = null;
  let action: TurnAction | null = null;
  let plan: Extract<ThreadStructureTurnItem, { type: "todo_list" }> | null = null;
  // Newest first: only the end of the conversation can belong to the running turn.
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const item = rows[index]!.item;
    if (item.runId !== runId) {
      if (item.runId === null) continue;
      break;
    }
    if (item.type === "todo_list") {
      plan ??= item;
      continue;
    }
    if (item.status === "running") current ??= item;
    action ??= turnAction(item);
  }
  const next = plan?.steps.find((step) => step.status !== "completed");
  return {
    step: current === null ? null : turnItemStep(current),
    action,
    tasks:
      plan === null || next === undefined
        ? null
        : {
            done: plan.steps.filter((step) => step.status === "completed").length,
            total: plan.steps.length,
            current: (plan.steps.find((step) => step.status === "running") ?? next).text,
          },
  };
}

/** A run's age as the pill counts it: "8s", "2m 14s", "1h 05m". */
export function pillElapsed(startedAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 1_000) || 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${pad(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

/** A value that changes only once a new one has stayed the same for a while. */
export interface SettledState {
  readonly key: string;
  readonly settled: string | null;
  readonly next: string | null;
  readonly settlesAt: number | null;
}

/**
 * Holds the pill's step: the last one named stays until another has lasted `PILL_STEP_DELAY_MS`,
 * so a burst of tools or the pause between two of them does not make the label flicker. Returns
 * `state` itself when nothing changes, so it can run on every render.
 */
export function stepSettled(
  state: SettledState | null,
  input: { readonly key: string; readonly value: string | null; readonly settlePassed: boolean },
  now: () => number,
): SettledState {
  const { key, value } = input;
  const settled = state?.key === key ? state.settled : null;
  if (value === settled) {
    return state?.key === key && state.settlesAt === null
      ? state
      : { key, settled, next: null, settlesAt: null };
  }
  if (state?.key === key && state.settlesAt !== null && state.next === value) {
    return input.settlePassed ? { key, settled: value, next: null, settlesAt: null } : state;
  }
  return { key, settled, next: value, settlesAt: now() + PILL_STEP_DELAY_MS };
}

/** Follows one conversation's turns, to say "Done in 2m 14s" for one the user saw run. */
export type TurnDoneState =
  | { readonly phase: "idle"; readonly key: string }
  | {
      readonly phase: "running";
      readonly key: string;
      readonly startedAt: string;
      /** The first `startedAt` seen, which stays when the server's own replaces it. */
      readonly seed: string;
    }
  | {
      readonly phase: "done";
      readonly key: string;
      readonly tookMs: number;
      readonly hideAt: number;
    };

/** Returns `state` itself when nothing changes, so it can run on every render. */
export function stepTurnDone(
  state: TurnDoneState | null,
  input: {
    readonly key: string;
    /** When the running turn started, on the server's clock; null while none runs. */
    readonly startedAt: string | null;
    /** When the newest turn ended well, on the server's clock; null for any other ending. */
    readonly completedAt: string | null;
    readonly hidePassed: boolean;
  },
  now: () => number,
  toServerClock: (deviceMs: number) => number,
): TurnDoneState {
  const { key, startedAt } = input;
  if (startedAt !== null) {
    if (state?.phase !== "running" || state.key !== key) {
      return { phase: "running", key, startedAt, seed: startedAt };
    }
    return state.startedAt === startedAt ? state : { ...state, startedAt };
  }
  if (state === null || state.key !== key) return { phase: "idle", key };
  if (state.phase === "idle") return state;
  if (state.phase === "done") return input.hidePassed ? { phase: "idle", key } : state;
  if (input.completedAt === null) return { phase: "idle", key };
  const seenAt = now();
  const completedAt = Date.parse(input.completedAt);
  const tookMs = completedAt - Date.parse(state.startedAt);
  // A device that slept through the end has nothing fresh to say about it.
  const fresh = toServerClock(seenAt) - completedAt < PILL_DONE_FRESH_MS;
  return fresh && tookMs >= PILL_DONE_MIN_TURN_MS
    ? { phase: "done", key, tookMs, hideAt: seenAt + PILL_DONE_VISIBLE_MS }
    : { phase: "idle", key };
}

const APPROVAL_ASK: Record<ProviderRequestKind, string> = {
  command: "wants to run a command",
  "file-change": "wants to change files",
  "file-read": "wants to read a file",
  permission: "needs your permission",
  "mcp-elicitation": "is asking you",
};

/** "Scout wants to run a command in Terminal". */
export const approvalTitle = (
  approval: { readonly requestKind: ProviderRequestKind; readonly appName?: string | undefined },
  name: string,
) =>
  `${name} ${APPROVAL_ASK[approval.requestKind]}${approval.appName ? ` in ${approval.appName}` : ""}`;

/** "Scout has a question", "Scout has 3 questions". */
export const questionTitle = (
  request: { readonly questions: ReadonlyArray<unknown> },
  name: string,
) => {
  const { length } = request.questions;
  return `${name} has ${length === 1 ? "a question" : `${length} questions`}`;
};

/** Who asks from a child conversation; its own title is on the card, where it has room. */
export const childAskerName = (child: { readonly sideChat: boolean }) =>
  child.sideChat ? "A side chat" : "A helper";

/** The phrases a bot's pill opens a turn with; one per turn, so the pill does not fidget. */
const OPENING_PHRASES = ["On it", "Thinking it over", "Working on it", "Piecing it together"];

export function openingPhrase(startedAt: string): string {
  let seed = 0;
  for (const char of startedAt) seed += char.charCodeAt(0);
  return OPENING_PHRASES[seed % OPENING_PHRASES.length]!;
}
