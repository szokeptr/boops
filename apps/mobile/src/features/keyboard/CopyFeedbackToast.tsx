import { HeaderHeightContext } from "@react-navigation/elements";
import { useContext } from "react";
import { Platform } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toast } from "../../components/ui/Toast";
import { useToolbarLayout } from "../../components/ui/useToolbarLayout";
import { MOBILE_MOTION } from "../../lib/designTokens";
import { APP_BAR_HEIGHT } from "../../lib/layoutMetrics";

export interface CopyFeedback {
  readonly phase: "idle" | "success" | "error";
  readonly label: string | null;
  readonly description: string | null;
}

export function CopyFeedbackToast(props: {
  readonly progress: CopyFeedback;
  readonly onDismiss: () => void;
}) {
  const { progress, onDismiss } = props;
  const insets = useSafeAreaInsets();
  // Keyboard-copy feedback sits outside the screen's native header context.
  const headerHeight = useContext(HeaderHeightContext) ?? insets.top + APP_BAR_HEIGHT;
  const toolbar = useToolbarLayout();
  const top =
    Platform.OS === "android"
      ? toolbar.paddingTop + toolbar.height + toolbar.paddingBottom + 8
      : headerHeight + 8;

  if (progress.phase === "idle") {
    return null;
  }

  return (
    <Animated.View
      entering={FadeIn.duration(MOBILE_MOTION.enter).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(MOBILE_MOTION.exit).reduceMotion(ReduceMotion.System)}
      className="absolute inset-x-3 z-[100]"
      style={{ top }}
      pointerEvents="box-none"
      onAccessibilityEscape={onDismiss}
    >
      <Toast
        singleLine
        message={progress.label ?? ""}
        description={progress.description ?? undefined}
        tone={progress.phase === "error" ? "danger" : "success"}
      />
    </Animated.View>
  );
}
