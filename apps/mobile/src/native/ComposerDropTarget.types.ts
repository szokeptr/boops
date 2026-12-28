import type { ProjectAvatar } from "@t3tools/contracts";
import type { ReactNode } from "react";
import type { ViewProps } from "react-native";

import type { ComposerDrop } from "../lib/composerImages";

export interface ComposerDropTargetProps {
  /** False while the composer is locked or replaced, when a drop has nowhere to land. */
  readonly enabled: boolean;
  /** Names and colours the drop label in a bot's chat. */
  readonly botName: string | null;
  readonly botAvatar: ProjectAvatar | null;
  /** A drop landed; `onDrop` follows once its items are read. */
  readonly onDropStart: () => void;
  readonly onDrop: (drop: ComposerDrop) => void;
  /** How far the header reaches below the safe area. */
  readonly topInset: number;
  readonly onLayout?: ViewProps["onLayout"];
  readonly children: ReactNode;
}
