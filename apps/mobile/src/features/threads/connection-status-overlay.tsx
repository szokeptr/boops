import { GlassView } from "expo-glass-effect";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";
import type { ConnectionStatus } from "./connection-status";

const UniwindGlassView = withUniwind(GlassView, {
  style: { fromClassName: "className" },
});

/** Floats the connection status over the feed, so it can come and go without moving anything. */
export function ConnectionStatusOverlay(props: {
  readonly colorScheme: "light" | "dark";
  readonly status: ConnectionStatus | null;
  readonly top: number;
  readonly left: number;
  readonly right: number;
}) {
  const { status } = props;
  const visible = status !== null;
  // The last status stays rendered while the pill fades out.
  const [last, setLast] = useState(status);
  if (status !== null && (last?.label !== status.label || last.tone !== status.tone)) {
    setLast(status);
  }
  const shown = status ?? last;
  const opacity = useDerivedValue(
    () =>
      withTiming(visible ? 1 : 0, {
        duration: visible ? 180 : 120,
        reduceMotion: ReduceMotion.System,
      }),
    [visible],
  );
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  const content =
    shown === null ? null : (
      <Pressable
        accessibilityLabel={shown.label}
        accessibilityRole="button"
        className="h-11 flex-row items-center gap-2 px-4 active:opacity-70"
        onPress={shown.onPress}
      >
        {shown.tone === "reconnecting" ? (
          <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
        ) : (
          <View className="h-2 w-2 rounded-full bg-red-500" />
        )}
        <Text
          className="max-w-[260px] shrink font-t3-medium text-xs text-foreground"
          numberOfLines={1}
        >
          {shown.label}
        </Text>
      </Pressable>
    );

  return (
    <View
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      className="absolute z-40 items-center"
      style={{ top: props.top, left: props.left, right: props.right }}
    >
      {NATIVE_LIQUID_GLASS_SUPPORTED ? (
        // Glass under a fading parent renders flat, so the material fades itself.
        <UniwindGlassView
          colorScheme={props.colorScheme}
          glassEffectStyle={{ style: visible ? "regular" : "none", animate: true }}
          isInteractive
          className="overflow-hidden rounded-full"
        >
          <Animated.View style={fadeStyle}>{content}</Animated.View>
        </UniwindGlassView>
      ) : (
        <Animated.View
          className="overflow-hidden rounded-full border border-border bg-glass-fallback shadow-md shadow-black/10"
          style={fadeStyle}
        >
          {content}
        </Animated.View>
      )}
    </View>
  );
}
