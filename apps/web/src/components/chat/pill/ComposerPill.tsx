import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  approvalTitle,
  arrangePill,
  childAskerName,
  deriveTurnWork,
  openingPhrase,
  questionTitle,
} from "@t3tools/client-runtime/state/pill";
import {
  botProgress,
  progressBesideThread,
  progressConversationId,
} from "@t3tools/client-runtime/state/progress";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { botBubbleColors } from "@t3tools/client-runtime/bot-avatar";
import { specFor } from "@t3tools/shared/botAvatar";
import { furLookFor } from "@t3tools/shared/furAvatar";
import { formatDuration } from "@t3tools/shared/orchestrationTiming";
import { progressView } from "@t3tools/shared/progress";
import {
  CheckIcon,
  CircleAlertIcon,
  MessageCircleQuestionMarkIcon,
  Minimize2Icon,
  RefreshCwIcon,
  ShieldIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useNowMinute } from "../../../hooks/useNowMinute";
import type { PendingApproval } from "../../../session-logic";
import { useProgress } from "../../../state/progress";
import { childThreadRequestsAtom } from "../../../state/threads";
import { type ThreadSyncPhase, threadSyncLabel } from "../../../threadSync";
import { BotAvatar } from "../../bots/BotAvatar";
import { ProgressMark } from "../../homeFeed/HomeProgressRow";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/spinner";
import type { ComposerBannerStackItem } from "../ComposerBannerStack";
import type { ThreadNowItem } from "../ThreadActivityBanners";
import { ApprovalCard } from "./ApprovalCard";
import { DictationWaveform } from "./DictationWaveform";
import { HelperApproval, HelperQuestion } from "./HelperAsk";
import { type DictationSession, useDictationSession } from "./dictationStore";
import { PillClock } from "./PillClock";
import { PillShell, type PillState } from "./PillShell";
import { QuestionCard, type QuestionCardProps } from "./QuestionCard";
import { useSettledStep, useTurn } from "./useTurn";
import { PillProgressRows, WorkCard } from "./WorkCard";

const prose = (content: ReactNode) => (
  <div className="max-h-[min(16rem,40dvh)] select-text overflow-y-auto px-2 py-1 text-muted-foreground leading-5 whitespace-pre-wrap wrap-anywhere [scrollbar-width:thin]">
    {content}
  </div>
);

function DismissButton(props: { readonly label: string; readonly onClick: () => void }) {
  return (
    <Button size="icon-xs" variant="ghost-muted" aria-label={props.label} onClick={props.onClick}>
      <XIcon />
    </Button>
  );
}

function voiceState(session: DictationSession | null): PillState | null {
  if (session === null) return null;
  const { phase } = session;
  if (phase === "error") {
    return {
      kind: "voice",
      id: "voice:error",
      icon: <CircleAlertIcon className="text-destructive" />,
      label: session.error ?? "Dictation failed",
      announce: "alert",
      card:
        session.errorAction === "settings"
          ? prose("Allow microphone access for this app in your browser or system settings.")
          : undefined,
      actions: (
        <>
          {session.errorAction === "retry" ? (
            <Button size="xs" variant="ghost" onClick={session.start}>
              Try again
            </Button>
          ) : null}
          <DismissButton label="Dismiss" onClick={session.cancel} />
        </>
      ),
    };
  }
  if (phase === "recording" && session.stream !== null && session.startedAt !== null) {
    return {
      kind: "voice",
      id: "voice:recording",
      label: "Recording",
      face: (
        <>
          <DictationWaveform stream={session.stream} />
          <span className="text-muted-foreground">
            <PillClock startedAt={session.startedAt} />
          </span>
        </>
      ),
    };
  }
  return {
    kind: "voice",
    // One id for both, so a fast start does not flicker through a face of its own.
    id: phase === "transcribing" ? "voice:transcribing" : "voice:preparing",
    icon: <Spinner className="size-3.5" />,
    label: phase === "transcribing" ? "Transcribing…" : "Starting the microphone…",
    announce: "status",
  };
}

const placeOf = (waiting: number) => (waiting > 1 ? `1 of ${waiting}` : undefined);

const noticeKind = (item: ComposerBannerStackItem): PillState["kind"] =>
  item.id.startsWith("environment-unavailable:")
    ? "connection"
    : item.id.startsWith("usage-limit-recovery:")
      ? "limit"
      : item.variant === "error"
        ? "error"
        : "notice";

function noticeState(item: ComposerBannerStackItem): PillState {
  const tone =
    item.variant === "error"
      ? "text-destructive"
      : item.variant === "warning"
        ? "text-warning"
        : "text-muted-foreground";
  return {
    kind: noticeKind(item),
    id: item.id,
    icon: <span className={`flex ${tone}`}>{item.icon}</span>,
    label: item.title,
    // A one-line error says everything already. The face is a button, which cannot hold another,
    // such as an account's address that shows on a click.
    detail: item.description === item.title || item.children != null ? undefined : item.description,
    // A panel someone asked for, such as usage, opens at once.
    asks: item.children != null,
    card:
      item.children != null || item.more != null || item.description ? (
        <>
          {item.description ? prose(item.description) : null}
          {item.children}
          {item.more ? <div className="flex flex-wrap gap-1 px-1 pt-1">{item.more}</div> : null}
        </>
      ) : undefined,
    wideActions: noticeKind(item) !== "connection",
    ...(item.variant === "error" || item.variant === "warning" ? { announce: "alert" } : {}),
    actions:
      item.actions || item.onDismiss ? (
        <>
          {item.actions}
          {item.onDismiss ? (
            <DismissButton label={item.dismissLabel ?? "Dismiss"} onClick={item.onDismiss} />
          ) : null}
        </>
      ) : undefined,
  };
}

function nowState(
  kind: PillState["kind"],
  item: ThreadNowItem | null,
  announce?: PillState["announce"],
): PillState | null {
  if (item === null) return null;
  return {
    kind,
    id: item.id,
    icon: item.icon,
    label: item.title,
    // The face is a button, which cannot hold the links some descriptions have.
    detail: typeof item.description === "string" ? item.description : undefined,
    actions: item.actions,
    card: item.description ? prose(item.description) : undefined,
    ...(announce ? { announce } : {}),
  };
}

export interface ComposerPillProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly project: EnvironmentProject | null;
  readonly isBot: boolean;
  /** The draft dictation writes into. */
  readonly draftKey: string;
  readonly work: {
    readonly startedAt: string | null;
    readonly runId: string | null;
    readonly items: ReadonlyArray<ThreadStructureVisibleTurnItem>;
    readonly working: boolean;
    /** The turn is open, but it waits for the user rather than works. */
    readonly waiting: boolean;
    readonly compacting: boolean;
    readonly startingLabel: string | null;
    /** When the newest turn ended well. */
    readonly completedAt: string | null;
  };
  readonly approval: {
    readonly request: PendingApproval;
    readonly waiting: number;
    readonly disabled: boolean;
    readonly isResponding: boolean;
    readonly cwd: string | undefined;
    readonly onRespond: Parameters<typeof ApprovalCard>[0]["onRespond"];
  } | null;
  readonly question: Omit<QuestionCardProps, "accent"> | null;
  readonly onOpenThread: (threadId: ThreadId, environmentId: EnvironmentId) => void;
  /** A request in the conversation, such as for a secret, that is out of view. */
  readonly unseenAsk: { readonly onShow: () => void } | null;
  readonly notices: ReadonlyArray<ComposerBannerStackItem>;
  readonly stopping: ThreadNowItem | null;
  readonly childInput: ThreadNowItem | null;
  readonly background: ThreadNowItem | null;
  readonly lifecycle: ThreadNowItem | null;
  readonly goal: ThreadNowItem | null;
  readonly syncPhase: ThreadSyncPhase | null;
  readonly scroll: Parameters<typeof PillShell>[0]["scroll"];
  readonly below?: boolean | undefined;
}

/** Everything live in this conversation, as the one pill above its composer. */
export function ComposerPill(props: ComposerPillProps) {
  const { approval, environmentId, isBot, project, question, threadId, work } = props;
  const name = isBot && project ? project.title : "The agent";
  const bot = isBot ? project : null;
  const dictation = useDictationSession(props.draftKey);
  const children = useAtomValue(childThreadRequestsAtom(props.threadRef));
  const accent = bot === null ? null : botBubbleColors(bot.avatar ?? specFor(bot.title));
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const entries = useProgress();
  const progress =
    project === null
      ? []
      : progressBesideThread(
          botProgress(entries, { environmentId, projectId: project.id }).filter(
            ({ item }) => progressConversationId(item, project) === threadId,
          ),
          threadId,
          { helpers: !isBot },
        );
  const turn = deriveTurnWork(work.items, work.working ? work.runId : null);
  const step = useSettledStep(`${props.threadKey}:${work.runId}`, turn.step);
  const turnState = useTurn(environmentId, {
    key: props.threadKey,
    startedAt: work.working ? work.startedAt : null,
    completedAt: work.completedAt,
  });
  const done = turnState.phase === "done" ? turnState : null;

  const face =
    bot === null ? (
      <Spinner className="size-3.5" />
    ) : (
      <BotAvatar avatar={bot.avatar ?? null} name={bot.title} status="working" size={24} />
    );
  const workingState = (): PillState | null => {
    if (!work.working || work.waiting) return null;
    const quiet =
      bot === null
        ? (work.startingLabel ?? "Working")
        : openingPhrase(turnState.phase === "running" ? turnState.seed : "");
    const label = work.compacting && !isBot ? "Compacting" : (step ?? quiet);
    const hasCard = turn.action !== null || turn.tasks !== null || progress.length > 0;
    return {
      kind: "working",
      id: "working",
      icon: work.compacting && !isBot ? <Minimize2Icon /> : face,
      label,
      clock:
        work.startedAt === null ? undefined : (
          <PillClock startedAt={work.startedAt} environmentId={environmentId} />
        ),
      card: hasCard ? <WorkCard work={turn} progress={progress} /> : undefined,
    };
  };
  const [first] = progress;
  const progressState = (): PillState | null => {
    // Beside a running turn the card already lists it.
    if (first === undefined || (work.working && !work.waiting)) return null;
    const view = progressView(first.item, nowMs);
    const only = progress.length === 1;
    return {
      kind: "progress",
      id: only ? `progress:${first.item.id}` : "progress",
      icon: <ProgressMark item={first.item} part={view.part} moving={view.moving} small />,
      label: only ? first.item.title : `${progress.length} in progress`,
      detail: only ? (view.flag?.label ?? view.facts[0]) : first.item.title,
      card: <PillProgressRows entries={progress} />,
    };
  };

  const [childApproval] = children.approvals;
  const [childQuestion] = children.questions;
  const openChild = ({ thread }: { readonly thread: ScopedThreadRef }) =>
    props.onOpenThread(thread.threadId, thread.environmentId);

  const { face: held, behind } = arrangePill<PillState>([
    voiceState(dictation),
    ...props.notices.map(noticeState),
    approval === null
      ? null
      : {
          kind: "approval",
          id: `approval:${approval.request.requestId}`,
          icon: <ShieldIcon className="text-warning" />,
          label: approvalTitle(approval.request, name),
          detail: placeOf(approval.waiting),
          asks: true,
          announce: "alert",
          card: (
            <ApprovalCard
              approval={approval.request}
              name={name}
              cwd={approval.cwd}
              threadRef={props.threadRef ?? undefined}
              disabled={approval.disabled}
              isResponding={approval.isResponding}
              onRespond={approval.onRespond}
            />
          ),
        },
    childApproval === undefined
      ? null
      : {
          kind: "approval",
          id: `approval:${childApproval.approval.requestId}`,
          icon: <ShieldIcon className="text-warning" />,
          label: approvalTitle(childApproval.approval, childAskerName(childApproval)),
          detail: placeOf(children.approvals.length),
          asks: true,
          announce: "alert",
          card: (
            <HelperApproval
              key={childApproval.approval.requestId}
              entry={childApproval}
              name={childAskerName(childApproval)}
              onOpen={() => openChild(childApproval)}
            />
          ),
        },
    question === null
      ? null
      : {
          kind: "question",
          id: `question:${question.prompt.requestId}`,
          icon: <MessageCircleQuestionMarkIcon className="text-warning" />,
          label: questionTitle(question.prompt, name),
          asks: true,
          announce: "alert",
          card: <QuestionCard key={question.prompt.requestId} {...question} accent={accent} />,
        },
    childQuestion === undefined
      ? null
      : {
          kind: "question",
          id: `question:${childQuestion.question.requestId}`,
          icon: <MessageCircleQuestionMarkIcon className="text-warning" />,
          label: questionTitle(childQuestion.question, childAskerName(childQuestion)),
          detail: placeOf(children.questions.length),
          asks: true,
          announce: "alert",
          card: (
            <HelperQuestion
              key={childQuestion.question.requestId}
              entry={childQuestion}
              accent={accent}
              onOpen={() => openChild(childQuestion)}
            />
          ),
        },
    nowState("stopping", props.stopping, "status"),
    props.unseenAsk === null
      ? null
      : {
          kind: "attention",
          id: "unseen-ask",
          icon: <MessageCircleQuestionMarkIcon className="text-warning" />,
          label: `${name} is waiting for your answer`,
          announce: "status",
          actions: (
            <Button size="xs" variant="ghost" onClick={props.unseenAsk.onShow}>
              Show
            </Button>
          ),
        },
    nowState("attention", props.childInput, "alert"),
    workingState(),
    done === null
      ? null
      : {
          kind: "done",
          id: "done",
          icon: <CheckIcon className="text-success" />,
          label: "Done",
          detail: `in ${formatDuration(done.tookMs)}`,
        },
    props.syncPhase === null
      ? null
      : {
          kind: "syncing",
          id: "syncing",
          icon: <RefreshCwIcon className="text-muted-foreground" />,
          label: <span data-composer-sync-status="">{threadSyncLabel(props.syncPhase)}</span>,
          announce: "status",
        },
    nowState("background", props.background),
    progressState(),
    nowState("lifecycle", props.lifecycle),
    nowState("goal", props.goal),
  ]);
  return (
    <PillShell
      face={held}
      behind={behind}
      tint={bot === null ? null : furLookFor(bot.avatar, bot.title).coat}
      scroll={props.scroll}
      below={props.below}
    />
  );
}
