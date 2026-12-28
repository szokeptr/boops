import { View } from "react-native";

import type { ComposerDropTargetProps } from "./ComposerDropTarget.types";

export function ComposerDropTarget({ children, onLayout }: ComposerDropTargetProps) {
  return (
    <View className="flex-1" onLayout={onLayout}>
      {children}
    </View>
  );
}
