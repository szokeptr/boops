import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  finishedLine,
  progressConversationId,
  type ProgressEntry,
  progressLink,
  progressThreadId,
} from "@t3tools/client-runtime/state/progress";
import type { ProgressItem, ThreadId } from "@t3tools/contracts";
import {
  type ProgressFlagTone,
  progressSteps,
  type ProgressStepState,
  progressView,
} from "@t3tools/shared/progress";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { useNowMinuteMs } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { BotAvatarSlot } from "../bots/BotAvatarSlot";
import { ProgressRing } from "./ProgressRing";

const MARK = 25;

const FLAG_TONES: Record<ProgressFlagTone, string> = {
  attention: "text-warning-foreground",
  danger: "text-danger-foreground",
  muted: "text-foreground/80",
};

const ENDED_MARKS = {
  "needs-you": { icon: "exclamationmark.circle.fill", tint: "accent-warning-foreground" },
  failed: { icon: "xmark.circle.fill", tint: "accent-danger-foreground" },
  done: { icon: "checkmark.circle", tint: "accent-icon-muted" },
  stopped: { icon: "minus.circle", tint: "accent-icon-subtle" },
} as const satisfies Record<string, { icon: AppSymbolName; tint: string }>;

/** How it goes, at a glance: filled as far as it is, or how it ended. */
export function ProgressMark(props: {
  readonly item: ProgressItem;
  readonly part: number | null;
  /** Showing signs of life; without them the mark steps back. */
  readonly moving: boolean;
  readonly size?: number;
}) {
  const { state } = props.item;
  const size = props.size ?? MARK;
  if (state === "working" || state === "waiting") {
    return (
      <View style={{ opacity: props.moving ? 1 : 0.5 }}>
        <ProgressRing part={props.part} size={size} />
      </View>
    );
  }
  const mark = ENDED_MARKS[state];
  return <SymbolView name={mark.icon} size={size} tintColorClassName={mark.tint} />;
}

export interface ProgressActions {
  readonly openBot: (bot: BotRow) => void;
  readonly openThread: (entry: ProgressEntry, threadId: ThreadId) => void;
  readonly hide: (entry: ProgressEntry) => void;
}

/** Watch the work, open its conversation, or take it off the list: a tap, or a long press on a row. */
export function ProgressMenu(props: {
  readonly entry: ProgressEntry;
  readonly bot: BotRow | null;
  readonly actions: ProgressActions;
  readonly longPress?: boolean;
  readonly children: ReactNode;
}) {
  const { entry, bot, actions } = props;
  const { item } = entry;
  const threadId = progressThreadId(item);
  const link = progressLink(item);
  const conversationId = bot && progressConversationId(item, bot);
  const opensWork = (threadId !== null && threadId !== conversationId) || link !== null;
  const menu = [
    ...(opensWork ? [{ id: "watch", title: "Watch it work", image: "arrow.up.right" }] : []),
    ...(bot ? [{ id: "open", title: "Open conversation", image: "bubble.left" }] : []),
    ...(entry.canAct ? [{ id: "hide", title: "Hide", image: "eye.slash" }] : []),
  ];
  if (menu.length === 0) return props.children;
  return (
    <Menu
      actions={menu}
      shouldOpenOnLongPress={props.longPress}
      {...(props.longPress ? { style: { flex: 1 } } : {})}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "open" && bot) {
          actions.openBot({ ...bot, mainThreadId: conversationId });
        }
        if (nativeEvent.event === "hide") actions.hide(entry);
        if (nativeEvent.event !== "watch") return;
        if (threadId !== null) actions.openThread(entry, threadId);
        else if (link !== null) void tryOpenExternalUrl(link, "markdown-link");
      }}
    >
      {props.children}
    </Menu>
  );
}

/** What just finished, on one line however much it is. Tap it for the rows. */
export function FinishedRows(props: {
  readonly entries: ReadonlyArray<ProgressEntry>;
  /** Returns a keyed row. */
  readonly renderRow: (entry: ProgressEntry, last: boolean) => ReactNode;
}) {
  const { entries } = props;
  const [expanded, setExpanded] = useState(false);
  const [only] = entries;
  if (only === undefined) return null;
  if (entries.length === 1) return props.renderRow(only, true);
  const { label, names } = finishedLine(entries);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${names}`}
        accessibilityState={{ expanded }}
        className="flex-row items-start gap-3 px-5 py-2.5 active:opacity-70"
        onPress={() => setExpanded(!expanded)}
      >
        <View className="pt-0.5">
          <SymbolView
            name={ENDED_MARKS.done.icon}
            size={MARK}
            tintColorClassName={ENDED_MARKS.done.tint}
          />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="font-t3-semibold leading-snug text-foreground/75">{label}</Text>
          {expanded ? null : (
            <Text textRole="label" numberOfLines={1} className="mt-0.5 text-foreground-muted">
              {names}
            </Text>
          )}
        </View>
        <View className="h-6 w-8 items-center justify-center">
          <SymbolView
            name={expanded ? "chevron.up" : "chevron.down"}
            size={13}
            tintColorClassName="accent-icon-subtle"
          />
        </View>
      </Pressable>
      {expanded
        ? entries.map((entry, index) => props.renderRow(entry, index === entries.length - 1))
        : null}
    </>
  );
}

/** One piece of work: where it stands and when it will be done. Tap it for its steps. */
export function ProgressRow(props: {
  readonly entry: ProgressEntry;
  readonly bot: BotRow | null;
  readonly actions: ProgressActions;
  readonly last: boolean;
}) {
  const { entry, bot, actions } = props;
  const { item } = entry;
  const now = useNowMinuteMs();
  const [expanded, setExpanded] = useState(false);
  const view = progressView(item, now);
  const ended = item.state === "done" || item.state === "stopped";
  const row = (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Shows the details"
      accessibilityState={{ expanded }}
      className="min-w-0 flex-1 active:opacity-70"
      onPress={() => setExpanded(!expanded)}
    >
      <Text className={cn("font-t3-semibold leading-snug", ended && "text-foreground/75")}>
        {item.title}
      </Text>
      <Text textRole="label" className="mt-0.5 text-foreground-muted tabular-nums">
        {view.flag ? (
          <Text textRole="label" className={cn("font-t3-semibold", FLAG_TONES[view.flag.tone])}>
            {view.flag.label}
          </Text>
        ) : null}
        {view.flag ? " · " : ""}
        {[...view.facts, bot?.name ?? "A bot"].join(" · ")}
      </Text>
      {item.note ? (
        <Text
          textRole="label"
          numberOfLines={expanded ? undefined : view.flag === null ? 1 : 2}
          className="mt-0.5 text-foreground/75"
        >
          {item.note}
        </Text>
      ) : null}
      {expanded ? <Steps item={item} /> : null}
    </Pressable>
  );
  return (
    <View className="flex-row items-start gap-3 px-5 pt-2.5">
      <View className="pt-0.5">
        <ProgressMark item={item} part={view.part} moving={view.moving} />
      </View>
      <View
        className={cn(
          "min-w-0 flex-1 flex-row items-start gap-3 pb-2.5",
          !props.last && "border-b border-foreground/8",
        )}
      >
        <ProgressMenu entry={entry} bot={bot} actions={actions} longPress>
          {row}
        </ProgressMenu>
        {bot ? (
          <BotAvatarSlot
            avatar={bot.avatar}
            name={bot.name}
            status="idle"
            size={32}
            animate={false}
          />
        ) : null}
      </View>
    </View>
  );
}

const STEP_TONES: Record<ProgressStepState, string> = {
  done: "text-foreground-muted",
  current: "font-t3-medium",
  failed: "font-t3-medium text-danger-foreground",
  next: "text-foreground-muted",
};

function Steps(props: { readonly item: ProgressItem }) {
  const steps = progressSteps(props.item);
  if (steps.length === 0) return null;
  return (
    <View className="mt-2 gap-1.5">
      {steps.map(({ label, state }) => (
        <View key={label} className="flex-row items-center gap-2">
          <View className="size-4 items-center justify-center">
            {state === "done" || state === "failed" ? (
              <SymbolView
                name={state === "done" ? "checkmark" : "xmark"}
                size={12}
                tintColorClassName={
                  state === "done" ? "accent-icon-muted" : "accent-danger-foreground"
                }
              />
            ) : (
              <View
                className={cn(
                  "size-1.5 rounded-full",
                  state === "current" ? "bg-foreground" : "bg-foreground/25",
                )}
              />
            )}
          </View>
          <Text textRole="footnote" className={cn("min-w-0 flex-1", STEP_TONES[state])}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}
