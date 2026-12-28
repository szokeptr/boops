import { botBubbleColors } from "@t3tools/client-runtime/bot-avatar";
import { specFor } from "@t3tools/shared/botAvatar";
import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type { ComposerDrop } from "../lib/composerImages";
import type { ComposerDropTargetProps } from "./ComposerDropTarget.types";

const NativeDropTarget = requireNativeView<
  ViewProps & {
    readonly dropEnabled: boolean;
    readonly dropTitle: string;
    readonly dropTopInset: number;
    readonly dropTint: string | undefined;
    readonly dropInk: string | undefined;
    readonly onComposerDropStart: () => void;
    readonly onComposerDrop: (event: NativeSyntheticEvent<ComposerDrop>) => void;
  }
>("T3ComposerEditor", "DropTarget");

/** The whole chat takes drags from other apps and hands them to its composer. */
export function ComposerDropTarget(props: ComposerDropTargetProps) {
  const { botName } = props;
  const colors = botName === null ? null : botBubbleColors(props.botAvatar ?? specFor(botName));
  return (
    <NativeDropTarget
      style={{ flex: 1 }}
      dropEnabled={props.enabled}
      dropTitle={botName === null ? "Drop to attach" : `Drop for ${botName}`}
      dropTopInset={props.topInset}
      dropTint={colors?.background}
      dropInk={colors?.foreground}
      onComposerDropStart={() => props.onDropStart()}
      onComposerDrop={(event) => props.onDrop(event.nativeEvent)}
      onLayout={props.onLayout}
    >
      {props.children}
    </NativeDropTarget>
  );
}
