import { useIsFocused } from "@react-navigation/native";
import { type ReactNode, useEffect, useState } from "react";
import { Animated as NativeAnimated, Easing, View, useAnimatedValue } from "react-native";

import type { ProjectAvatar } from "@t3tools/contracts";

import { usePaneRole } from "../../components/ui/Pane";
import { useAppActive, useReduceMotionEnabled } from "../../lib/appState";
import { BotAvatarSlot } from "../bots/BotAvatarSlot";
import { ShimmeringWorkContent } from "./thread-work-log";

const TYPING_LABELS = [
  "On it",
  "Thinking",
  "Mulling it over",
  "Working on it",
  "Piecing it together",
] as const;
const TYPING_LABEL_HOLD_MS = 3200;
const BOT_FACE_SIZE = 26;

function FadeIn(props: { readonly animate: boolean; readonly children: ReactNode }) {
  const opacity = useAnimatedValue(props.animate ? 0 : 1);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one native-driver fade when a new label mounts
  useEffect(() => {
    const fade = NativeAnimated.timing(opacity, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [opacity]);
  return <NativeAnimated.View style={{ opacity }}>{props.children}</NativeAnimated.View>;
}

/** A bot's working row reads like a friend typing, trying a new phrase every few seconds. */
export function ThreadTypingRow(props: {
  readonly startedAt: string;
  readonly minHeight: number;
  readonly bot: { readonly name: string; readonly avatar: ProjectAvatar | null };
}) {
  const seed = [...props.startedAt].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const focused = useIsFocused();
  const inSidebar = usePaneRole() === "sidebar";
  const appActive = useAppActive();
  const reduceMotion = useReduceMotionEnabled();
  // Not gated on list viewability: a freshly appended row often never gets a
  // viewability pass, and an off-screen native-driver loop costs no commits.
  const visible = (focused || inSidebar) && appActive;
  const animating = visible && !reduceMotion;
  const [step, setStep] = useState(0);
  const label = TYPING_LABELS[(seed + step) % TYPING_LABELS.length]!;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rotates the label on a timer, only while the screen is showing
  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => setStep((current) => current + 1), TYPING_LABEL_HOLD_MS);
    return () => clearInterval(timer);
  }, [visible]);

  return (
    <View
      accessible
      accessibilityLabel="Working"
      className="flex-row items-center gap-2.5 px-1"
      style={{ minHeight: props.minHeight }}
    >
      <BotAvatarSlot
        avatar={props.bot.avatar}
        name={props.bot.name}
        status="working"
        size={BOT_FACE_SIZE}
        animate={animating}
      />
      <FadeIn key={label} animate={step > 0 && !reduceMotion}>
        <ShimmeringWorkContent
          className="flex-none"
          compact
          icon="brain"
          iconSubtleColor="transparent"
          label={label}
          showIcon={false}
        />
      </FadeIn>
    </View>
  );
}
