import { useAtomValue } from "@effect/atom-react";
import { artifactAskLine, deriveArtifactAsk } from "@t3tools/client-runtime/state/artifact-ask";
import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  type ArtifactReference,
  AuthOrchestrationOperateScope,
  CommandId,
  ComposerContextId,
  type EnvironmentId,
  MessageId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { type ArtifactAskPick, artifactAskMessage } from "@t3tools/shared/artifactAsk";
import { artifactPointLabel } from "@t3tools/shared/artifactPoint";
import * as Haptics from "expo-haptics";
import * as Option from "effect/Option";
import { type Ref, useEffect, useEffectEvent, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Platform,
  Pressable,
  type TextInputInstance,
  View,
} from "react-native";
import { KeyboardStickyView, useKeyboardState } from "react-native-keyboard-controller";
import Animated, { FadeIn, FadeInDown, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { cn } from "../../lib/cn";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { useThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { useEnvironmentPresentation } from "../../state/presentation";
import { threadComposerErrorsAtom } from "../../state/thread-composer-error";
import { enqueueThreadOutboxMessage } from "../../state/thread-outbox";
import { threadEnvironment, useEnvironmentThread } from "../../state/threads";
import { useThreadOutboxMessages } from "../../state/use-thread-outbox";
import { useAtomCommand } from "../../state/use-atom-command";
import { answerConversationInPlace } from "../agent-awareness/notificationNavigation";
import { BotAvatarSlot } from "../bots/BotAvatarSlot";
import { useBotRows } from "../bots/useBotRows";
import { useSettledStep } from "../threads/pill/useTurn";

/** How far the keyboard covers what sits over the bar; the page gives up as much. */
export function useArtifactKeyboardInset(): number {
  const insets = useSafeAreaInsets();
  const height = useKeyboardState((state) => state.height);
  return Math.max(0, height - Math.max(insets.bottom, BAR_BOTTOM) + BAR_BOTTOM);
}

/** The push for a reply can arrive this long after the reply itself. */
const LATE_PUSH_MS = 10_000;

const BAR_TOP = 8;
/** Over the keyboard the bar needs no room for the home indicator. */
const BAR_BOTTOM = 8;

export interface ArtifactAskTarget {
  readonly bot: BotRow;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

/** The bot that keeps the artifact and its main conversation; null when it cannot be written to. */
export function useArtifactAskTarget(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): ArtifactAskTarget | null {
  const bot =
    useBotRows().rows.find(
      (row) => row.environmentId === environmentId && row.projectId === projectId,
    ) ?? null;
  const threadId = bot?.mainThreadId ?? null;
  const thread = useThreadShell(threadId === null ? null : { environmentId, threadId });
  const allowed = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  return allowed && bot !== null && threadId !== null && thread?.archivedAt === null
    ? { bot, environmentId, threadId }
    : null;
}

/** Puts the message in the bot's conversation; the phone sends it once the machine is reachable. */
async function queueAsk(
  target: ArtifactAskTarget,
  artifact: ArtifactReference,
  pick: ArtifactAskPick | null,
  text: string,
): Promise<MessageId> {
  const messageId = MessageId.make(uuidv4());
  // Model and modes stay unset so the conversation's own settings apply.
  await enqueueThreadOutboxMessage({
    environmentId: target.environmentId,
    threadId: target.threadId,
    messageId,
    commandId: CommandId.make(uuidv4()),
    ...artifactAskMessage({
      artifact,
      pick,
      elementContextId: ComposerContextId.make(uuidv4()),
      text,
    }),
    attachments: [],
    dispatchMode: "queue",
    createdAt: new Date().toISOString(),
  });
  return messageId;
}

/** What the bot says to the last message from here: that it is on it, then its reply. */
function AskAnswer(props: {
  readonly target: ArtifactAskTarget;
  readonly messageId: MessageId;
  readonly onOpenConversation: () => void;
  readonly onDismiss: () => void;
}) {
  const { bot, environmentId, threadId } = props.target;
  const visit = useAtomCommand(threadEnvironment.visit, { reportFailure: false });
  const connection = useEnvironmentPresentation(environmentId).presentation?.connection.phase;
  const queued = (useThreadOutboxMessages()[scopedThreadKey(environmentId, threadId)] ?? []).some(
    (message) => message.messageId === props.messageId,
  );
  const rejected =
    useAtomValue(threadComposerErrorsAtom)[scopedThreadKey(environmentId, threadId)]?.messageId ===
    props.messageId;
  const state = deriveArtifactAsk({
    projection: Option.getOrNull(useEnvironmentThread(environmentId, threadId).data),
    messageId: props.messageId,
    needsYou: bot.waiting?.threadId === threadId,
    held: rejected ? "rejected" : queued && connection !== "connected" ? "offline" : null,
  });
  const working = state.phase === "working";
  const replied = state.phase === "replied";
  const step = useSettledStep(state.runId ?? "", working ? state.step : null);
  const line = artifactAskLine(state, { name: bot.name, step });
  const expected = replied || state.phase === "working" || state.phase === "sending";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the system's banner for a reply that shows here
  useEffect(() => {
    if (!expected) return;
    const release = answerConversationInPlace(
      `/threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`,
    );
    const late = replied ? setTimeout(release, LATE_PUSH_MS) : undefined;
    return () => {
      clearTimeout(late);
      release();
    };
  }, [environmentId, threadId, expected, replied]);
  const readAt = state.phase === "replied" ? state.completedAt : null;
  const read = useEffectEvent((visitedAt: string) => {
    // iOS has no live regions.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(line);
    void visit({ environmentId, input: { threadId, visitedAt } });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a reply read here is read, and nothing the bot says after it
  useEffect(() => {
    if (readAt !== null) read(readAt);
  }, [readAt]);
  return (
    <Animated.View
      entering={FadeInDown.duration(180).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(120)}
      className="max-w-full flex-row items-start self-start rounded-[20px] rounded-bl-md bg-foreground/[0.07]"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={line}
        accessibilityHint={`Opens the conversation with ${bot.name}`}
        accessibilityLiveRegion="polite"
        onPress={props.onOpenConversation}
        className="min-w-0 shrink py-2.5 pl-3.5 active:opacity-60"
      >
        <Text
          numberOfLines={replied ? 4 : 1}
          className={cn("text-base", !replied && "text-foreground-muted")}
        >
          {line}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        hitSlop={6}
        onPress={props.onDismiss}
        className="size-11 items-center justify-center active:opacity-60"
      >
        <SymbolView
          name="xmark"
          size={12}
          weight="semibold"
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
    </Animated.View>
  );
}

function RoundButton(props: {
  readonly accessibilityLabel: string;
  readonly icon: "hand.point.up.left" | "arrow.up";
  readonly tone: "plain" | "selected" | "primary";
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const { tone } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: props.disabled, selected: tone === "selected" }}
      disabled={props.disabled}
      hitSlop={4}
      onPress={props.onPress}
      className={cn(
        "size-9 items-center justify-center rounded-full active:opacity-60",
        tone === "primary" ? "bg-primary" : tone === "selected" && "bg-subtle-strong",
      )}
    >
      <SymbolView
        name={props.icon}
        size={17}
        weight="semibold"
        tintColorClassName={
          tone === "primary"
            ? "accent-primary-foreground"
            : tone === "selected"
              ? "accent-primary"
              : "accent-icon-muted"
        }
      />
    </Pressable>
  );
}

/** Talk to the bot about the page it sits under. Docked, so nothing covers the page. */
export function ArtifactAskBar({
  inputRef,
  ...props
}: {
  readonly target: ArtifactAskTarget;
  readonly artifact: ArtifactReference;
  readonly canPoint: boolean;
  readonly pointing: boolean;
  readonly onPointingChange: (pointing: boolean) => void;
  readonly pick: ArtifactAskPick | null;
  readonly onClearPick: () => void;
  readonly onSent: () => void;
  readonly onOpenConversation: () => void;
  readonly inputRef: Ref<TextInputInstance>;
}) {
  const { target, pick, pointing } = props;
  const { bot } = target;
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [asked, setAsked] = useState<MessageId | null>(null);
  const bottom = Math.max(insets.bottom, BAR_BOTTOM);
  const send = async () => {
    if (text.trim() === "" || sending) return;
    setSending(true);
    setText("");
    try {
      setAsked(await queueAsk(target, props.artifact, pick, text));
      // The page that is about to change is behind the keyboard.
      Keyboard.dismiss();
      props.onSent();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      // Words written since then stay; the ones that were not sent come back before them.
      setText((current) => (current === "" ? text : `${text}\n${current}`));
      Dialog.alert("Couldn’t send", error instanceof Error ? error.message : "An error occurred.");
    }
    setSending(false);
  };
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: bottom - BAR_BOTTOM }}>
      <View
        className="border-t border-border/60 bg-screen px-3"
        style={{ paddingTop: BAR_TOP, paddingBottom: bottom }}
      >
        <View className="w-full max-w-2xl flex-row items-end gap-2 self-center">
          <View className="h-11 justify-center">
            <BotAvatarSlot avatar={bot.avatar} name={bot.name} status={bot.status} size={36} />
          </View>
          <View className="min-w-0 flex-1 gap-2">
            {asked !== null ? (
              <AskAnswer
                key={asked}
                target={target}
                messageId={asked}
                onOpenConversation={props.onOpenConversation}
                onDismiss={() => setAsked(null)}
              />
            ) : null}
            <View
              className="rounded-[22px] bg-foreground/[0.07]"
              style={{ borderCurve: "continuous" }}
            >
              {pick !== null ? (
                <Animated.View
                  entering={FadeIn.duration(160)}
                  className="flex-row items-center gap-2 pl-4 pt-1"
                >
                  <SymbolView
                    name="hand.point.up.left.fill"
                    size={13}
                    tintColorClassName="accent-icon-muted"
                  />
                  <Text numberOfLines={1} className="flex-1 text-sm text-foreground-muted">
                    {artifactPointLabel(pick.element)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove what you pointed at"
                    hitSlop={6}
                    onPress={props.onClearPick}
                    className="size-9 items-center justify-center active:opacity-60"
                  >
                    <SymbolView
                      name="xmark"
                      size={12}
                      weight="semibold"
                      tintColorClassName="accent-icon-muted"
                    />
                  </Pressable>
                </Animated.View>
              ) : null}
              <View className="flex-row items-end gap-0.5 p-1">
                <TextInput
                  ref={inputRef}
                  multiline
                  value={text}
                  onChangeText={setText}
                  accessibilityLabel={`Ask ${bot.name} about this page`}
                  placeholder={
                    pick !== null
                      ? "What should change here?"
                      : pointing
                        ? "Tap the part you mean"
                        : `Ask ${bot.name}`
                  }
                  className="max-h-32 min-h-9 flex-1 rounded-none border-0 bg-transparent px-3 py-2 text-base leading-5"
                />
                {props.canPoint ? (
                  <RoundButton
                    accessibilityLabel={pointing ? "Stop pointing" : "Point at something"}
                    icon="hand.point.up.left"
                    tone={pointing ? "selected" : "plain"}
                    onPress={() => props.onPointingChange(!pointing)}
                  />
                ) : null}
                {text.trim() !== "" ? (
                  <RoundButton
                    accessibilityLabel={`Send to ${bot.name}`}
                    icon="arrow.up"
                    tone="primary"
                    disabled={sending}
                    onPress={() => void send()}
                  />
                ) : null}
              </View>
            </View>
          </View>
        </View>
      </View>
    </KeyboardStickyView>
  );
}
