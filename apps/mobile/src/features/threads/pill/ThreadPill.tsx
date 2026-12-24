import { useAtomValue } from "@effect/atom-react";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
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
import type {
  EnvironmentThreadShell,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";
import type { SubagentPillSegment } from "@t3tools/client-runtime/state/thread-subagents";
import type { EnvironmentId, ProjectAvatar, ScopedThreadRef } from "@t3tools/contracts";
import { formatDuration } from "@t3tools/shared/orchestrationTiming";
import { progressView } from "@t3tools/shared/progress";
import type { ReactNode } from "react";
import { Keyboard, Linking, Pressable, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { type AppSymbolName, SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { useAppActive, useReduceMotionEnabled } from "../../../lib/appState";
import { useNowMinuteMs } from "../../../lib/clock";
import { useProject } from "../../../state/entities";
import { useEnvironmentPresentation } from "../../../state/presentation";
import { useProgress } from "../../../state/progress";
import { childThreadRequestsAtom } from "../../../state/threads";
import { useQuietThreadStructure } from "../../../state/use-thread-detail";
import { BotAvatarSlot } from "../../bots/BotAvatarSlot";
import { useConnectionDiagnosis } from "../../connection/ConnectionDiagnosisDetails";
import { BrowserPreviewButton } from "../../browser/browser-preview-button";
import { DevicePreviewButton } from "../../devices/device-preview-button";
import { ProgressMark } from "../../home-feed/ProgressRow";
import {
  DictationElapsedTime,
  PillVoiceWaveform,
} from "../../voice-input/ComposerDictationControl";
import { useGlobalVoiceInput } from "../../voice-input/VoiceInputProvider";
import type { ConnectionStatus } from "../connection-status";
import { PendingApprovalCard, type PendingApprovalCardProps } from "../PendingApprovalCard";
import { HelperApproval, HelperQuestion } from "./HelperAsk";
import { PillQuestionCard, type PillQuestionCardProps } from "./PillQuestionCard";
import { PillRow, PillShell, type PillState } from "./PillShell";
import { useRunFailureState } from "./useRunFailureState";
import { useSettledStep, useTurn } from "./useTurn";
import { useUsageLimitState } from "./useUsageLimitState";

const MAX_PROGRESS_ROWS = 4;
const NO_TURN_ITEMS: ReadonlyArray<ThreadStructureVisibleTurnItem> = [];

const glyph = (name: AppSymbolName, tint = "accent-icon-muted", size = 14) => (
  <SymbolView name={name} size={size} tintColorClassName={tint} type="monochrome" />
);

function useVoiceState(draftKey: string | null): PillState | null {
  const voice = useGlobalVoiceInput();
  if (draftKey === null || voice.ownerKey !== draftKey) return null;
  const { phase, error, errorAction } = voice.state;
  switch (phase) {
    case "idle":
      return null;
    case "error":
      return {
        kind: "voice",
        id: "voice:error",
        icon: glyph("exclamationmark.circle", "accent-danger-foreground"),
        label: error ?? "Dictation failed",
        announce: true,
        action:
          errorAction === "settings"
            ? { label: "Settings", onPress: () => void Linking.openSettings() }
            : null,
        onDismiss: voice.cancel,
      };
    case "recording":
      return {
        kind: "voice",
        id: "voice:recording",
        label: "Recording",
        face: (
          <>
            <PillVoiceWaveform audioLevels={voice.audioLevels} />
            <DictationElapsedTime
              className="text-sm text-foreground-muted"
              seconds={voice.elapsedSeconds}
            />
          </>
        ),
      };
    case "preparing":
    case "transcribing":
      return {
        kind: "voice",
        id: `voice:${phase}`,
        icon: <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />,
        label: phase === "transcribing" ? "Transcribing…" : "Starting the microphone…",
        announce: phase === "transcribing",
      };
  }
}

function PillSegment(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly accessibilityHint: string;
  readonly divided: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      hitSlop={{ top: 4, bottom: 2 }}
      onPress={props.onPress}
      className="h-10 shrink-0 flex-row items-center gap-1.5 px-3 active:opacity-60"
    >
      {props.divided ? <View className="absolute left-0 h-4 w-px bg-border" /> : null}
      {glyph(props.icon, "accent-foreground-muted", 13)}
      <Text className="font-t3-medium text-xs tabular-nums" numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  );
}

export interface ThreadPillProps {
  readonly colorScheme: "light" | "dark";
  readonly environmentId: EnvironmentId;
  readonly thread: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly detailRef: ScopedThreadRef | null;
  readonly draftKey: string | null;
  readonly bot: { readonly name: string; readonly avatar: ProjectAvatar | null } | null;
  /** Hides what belongs to a loaded conversation until this one has loaded. */
  readonly ready: boolean;
  readonly work: {
    readonly startedAt: string | null;
    /** The turn is open, but it waits for the user rather than works. */
    readonly waiting: boolean;
    readonly runId: string | null;
    readonly compacting: boolean;
    /** When the newest turn ended well. */
    readonly completedAt: string | null;
  };
  readonly connection: ConnectionStatus | null;
  readonly syncLabel: string | null;
  readonly approval: (PendingApprovalCardProps & { readonly waiting: number }) | null;
  readonly question: Omit<PillQuestionCardProps, "environmentId" | "canOperateThread"> | null;
  /** What a helper's question shares with the bot's own. */
  readonly questionLayout: Pick<PillQuestionCardProps, "accent" | "onInputFocusChange">;
  /** The request whose card is open, among this conversation's and its helpers'. */
  readonly front: string | null;
  readonly onFront: (requestId: string) => void;
  readonly cardMaxHeight: number;
  readonly typingInCard: boolean;
  readonly canOperateThread: boolean;
  readonly onOpenThread: (thread: ScopedThreadRef) => void;
  /** A request in the conversation, such as for a secret, that is out of view. */
  readonly unseenAsk: { readonly onShow: () => void } | null;
  readonly error: { readonly message: string; readonly onDismiss: () => void } | null;
  /** States the conversation's screen works out itself, such as a stop or a snooze. */
  readonly states: ReadonlyArray<PillState | null>;
  readonly devicePreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly browserPreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly agents: SubagentPillSegment | null;
  readonly onOpenAgents: () => void;
  readonly queuedCount: number;
  readonly onOpenQueue: () => void;
  readonly showScrollToEnd: boolean;
  readonly onScrollToEnd: () => void;
  readonly lift: SharedValue<number>;
  readonly askCoverage: SharedValue<number>;
}

/** Everything live in this conversation, as the one pill above its composer. */
export function ThreadPill(props: ThreadPillProps) {
  const { approval, bot, environmentId, question, ready, thread, threadKey, work } = props;
  const name = bot?.name ?? "The agent";
  const navigation = useNavigation();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const reduceMotion = useReduceMotionEnabled();
  const now = useNowMinuteMs();
  const project = useProject(scopeProjectRef(environmentId, thread.projectId));
  const entries = useProgress();
  // The quiet structure leaves streamed text out, so a reply being written re-renders nothing here.
  const turnItems =
    useQuietThreadStructure(props.detailRef)?.projection.visibleTurnItems ?? NO_TURN_ITEMS;
  const children = useAtomValue(childThreadRequestsAtom(props.detailRef));
  const voice = useVoiceState(props.draftKey);
  const limit = useUsageLimitState(thread, environmentId);
  const failure = useRunFailureState(thread);
  const { diagnosis } = useConnectionDiagnosis(
    environmentId,
    useEnvironmentPresentation(environmentId).presentation,
  );
  const offlineReason = diagnosis?.headline ?? props.connection?.reason ?? null;
  const turn = deriveTurnWork(turnItems, work.startedAt === null ? null : work.runId);
  const step = useSettledStep(`${threadKey}:${work.runId}`, turn.step);
  const turnState = useTurn(environmentId, {
    key: threadKey,
    startedAt: work.startedAt,
    completedAt: work.completedAt,
  });

  const progress =
    project === null || !ready
      ? []
      : progressBesideThread(
          botProgress(entries, { environmentId, projectId: thread.projectId }).filter(
            ({ item }) => progressConversationId(item, project) === thread.id,
          ),
          thread.id,
          { helpers: false },
        );
  const openProgress = () => {
    Keyboard.dismiss();
    navigation.navigate("BotProfile", {
      environmentId: String(environmentId),
      projectId: String(thread.projectId),
      threadId: String(thread.id),
    });
  };
  const shownRows = progress.length > MAX_PROGRESS_ROWS ? MAX_PROGRESS_ROWS - 1 : progress.length;
  const progressRows: ReactNode =
    progress.length === 0 ? null : (
      <>
        {progress.slice(0, shownRows).map(({ item }) => {
          const view = progressView(item, now);
          return (
            <PillRow
              key={item.id}
              icon={<ProgressMark item={item} part={view.part} moving={view.moving} size={17} />}
              label={item.title}
              detail={[view.flag?.label, ...view.facts].filter(Boolean).join(" · ")}
              onPress={openProgress}
            />
          );
        })}
        {progress.length > shownRows ? (
          <PillRow
            label={`${progress.length - shownRows} more in progress`}
            onPress={openProgress}
          />
        ) : null}
      </>
    );

  const workingState = (): PillState | null => {
    if (work.startedAt === null || work.waiting || !ready) return null;
    // A bot keeps its compaction to itself; it reads as the turn's own work.
    const compacting = work.compacting && bot === null;
    const { action, tasks } = turn;
    return {
      kind: "working",
      id: "working",
      icon: compacting ? (
        glyph("arrow.down.right.and.arrow.up.left")
      ) : bot ? (
        <BotAvatarSlot
          avatar={bot.avatar}
          name={bot.name}
          status="working"
          size={24}
          animate={focused && appActive && !reduceMotion}
        />
      ) : (
        <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
      ),
      label: compacting
        ? "Compacting"
        : (step ??
          (bot ? openingPhrase(turnState.phase === "running" ? turnState.seed : "") : "Working")),
      clock: { startedAt: work.startedAt, environmentId },
      card:
        action === null && tasks === null && progressRows === null ? undefined : (
          <>
            {tasks === null ? null : (
              <PillRow
                icon={glyph("list.number")}
                label={tasks.current}
                detail={`${tasks.done} of ${tasks.total} done`}
              />
            )}
            {action === null ? null : action.command === null ? (
              <PillRow
                icon={glyph(action.running ? "sparkles" : "checkmark", "accent-icon-muted", 13)}
                label={action.label}
              />
            ) : (
              <View className="m-1 flex-row items-start gap-2.5 rounded-2xl bg-subtle px-2.5 py-2.5">
                <View className="pt-0.5">
                  {glyph(action.running ? "terminal" : "checkmark", "accent-icon-muted", 13)}
                </View>
                <Text
                  selectable
                  className="min-w-0 flex-1 font-mono text-xs leading-normal text-foreground-secondary"
                  numberOfLines={4}
                >
                  {action.command}
                </Text>
              </View>
            )}
            {progressRows}
          </>
        ),
    };
  };
  const progressState = (): PillState | null => {
    const [first] = progress;
    // Beside a running turn the card already lists it.
    if (first === undefined || (work.startedAt !== null && !work.waiting)) return null;
    const view = progressView(first.item, now);
    const only = progress.length === 1;
    return {
      kind: "progress",
      id: only ? `progress:${first.item.id}` : "progress",
      icon: <ProgressMark item={first.item} part={view.part} moving={view.moving} size={17} />,
      label: only ? first.item.title : `${progress.length} in progress`,
      detail: only ? (view.flag?.label ?? view.facts[0]) : null,
      card: progressRows,
    };
  };

  const openChild = (child: { readonly thread: ScopedThreadRef }) => {
    Keyboard.dismiss();
    props.onOpenThread(child.thread);
  };

  const { face, behind } = arrangePill<PillState>([
    voice,
    props.connection === null
      ? null
      : {
          kind: "connection",
          id: "connection",
          icon: glyph("wifi.slash", "accent-warning-foreground"),
          label: props.connection.label,
          announce: true,
          card:
            offlineReason === null ? undefined : (
              <Text selectable className="px-2 py-1.5 text-sm text-foreground-muted">
                {offlineReason}
              </Text>
            ),
          action: { label: "Retry now", onPress: props.connection.onRetry },
        },
    approval === null
      ? null
      : {
          kind: "approval",
          id: approval.approval.requestId,
          icon: glyph("exclamationmark.shield", "accent-warning-foreground", 15),
          label: approvalTitle(approval.approval, name),
          detail: approval.waiting > 1 ? `1 of ${approval.waiting}` : null,
          asks: true,
          card: <PendingApprovalCard {...approval} />,
        },
    ...children.approvals.map((entry): PillState => ({
      kind: "approval",
      id: entry.approval.requestId,
      icon: glyph("exclamationmark.shield", "accent-warning-foreground", 15),
      label: approvalTitle(entry.approval, childAskerName(entry)),
      asks: true,
      announce: true,
      card: <HelperApproval entry={entry} onOpen={() => openChild(entry)} />,
    })),
    question === null
      ? null
      : {
          kind: "question",
          id: question.request.requestId,
          icon: glyph("questionmark.bubble", "accent-warning-foreground", 15),
          label: questionTitle(question.request, name),
          asks: true,
          card: (
            <PillQuestionCard
              {...question}
              environmentId={environmentId}
              canOperateThread={props.canOperateThread}
            />
          ),
        },
    ...children.questions.map((entry): PillState => ({
      kind: "question",
      id: entry.question.requestId,
      icon: glyph("questionmark.bubble", "accent-warning-foreground", 15),
      label: questionTitle(entry.question, childAskerName(entry)),
      asks: true,
      announce: true,
      card: (
        <HelperQuestion entry={entry} {...props.questionLayout} onOpen={() => openChild(entry)} />
      ),
    })),
    props.error === null
      ? null
      : {
          kind: "error",
          announce: true,
          id: `error:${props.error.message}`,
          icon: glyph("exclamationmark.circle", "accent-danger-foreground"),
          label: props.error.message,
          card: (
            <Text selectable className="px-2 py-1.5 text-sm text-foreground">
              {props.error.message}
            </Text>
          ),
          onDismiss: props.error.onDismiss,
        },
    // Elsewhere the failed turn says so itself, in the conversation.
    bot === null || !ready ? null : failure,
    limit,
    props.unseenAsk === null
      ? null
      : {
          kind: "attention",
          id: "unseen-ask",
          icon: glyph("questionmark.bubble", "accent-warning-foreground"),
          label: `${name} is waiting for you`,
          action: { label: "Show", onPress: props.unseenAsk.onShow },
        },
    ...props.states,
    workingState(),
    turnState.phase !== "done"
      ? null
      : {
          kind: "done",
          id: "done",
          icon: glyph("checkmark", "accent-adaptive-emerald-600-400", 13),
          label: "Done",
          detail: `in ${formatDuration(turnState.tookMs)}`,
        },
    props.syncLabel === null
      ? null
      : {
          kind: "syncing",
          id: "syncing",
          icon: <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />,
          label: props.syncLabel,
        },
    progressState(),
  ]);

  const { agents, browserPreview, devicePreview, queuedCount } = props;
  const previews = devicePreview !== null || browserPreview !== null;
  const compactPreview =
    face !== null ||
    agents !== null ||
    queuedCount > 0 ||
    (devicePreview !== null && browserPreview !== null);
  const segments =
    !previews && agents === null && queuedCount === 0 ? null : (
      <View className="shrink-0 flex-row items-center">
        {previews && face !== null ? <View className="h-4 w-px bg-border" /> : null}
        {devicePreview ? <DevicePreviewButton {...devicePreview} compact={compactPreview} /> : null}
        {browserPreview ? (
          <BrowserPreviewButton {...browserPreview} compact={compactPreview} />
        ) : null}
        {agents ? (
          <PillSegment
            icon="person.2"
            label={agents.label}
            accessibilityLabel={`Open agents, ${agents.accessibilityLabel}`}
            accessibilityHint="Opens this turn's subagents"
            divided={face !== null || previews}
            onPress={props.onOpenAgents}
          />
        ) : null}
        {queuedCount > 0 ? (
          <PillSegment
            icon="list.number"
            label={`${queuedCount} queued`}
            accessibilityLabel={`Open queue, ${queuedCount} messages`}
            accessibilityHint="Opens queued messages to send now, edit, or remove"
            divided={face !== null || previews || agents !== null}
            onPress={props.onOpenQueue}
          />
        ) : null}
      </View>
    );
  return (
    <PillShell
      colorScheme={props.colorScheme}
      face={face}
      behind={behind}
      front={props.front}
      onFront={props.onFront}
      cardMaxHeight={props.cardMaxHeight}
      typing={props.typingInCard}
      segments={segments}
      showScrollToEnd={props.showScrollToEnd}
      onScrollToEnd={props.onScrollToEnd}
      lift={props.lift}
      askCoverage={props.askCoverage}
      speaks={focused && appActive}
    />
  );
}
