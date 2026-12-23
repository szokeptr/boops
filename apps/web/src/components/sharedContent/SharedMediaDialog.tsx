import { galleryItems } from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, ProjectId, SharedContentItem } from "@t3tools/contracts";
import { useState } from "react";

import { useSharedContent } from "../../state/sharedContent";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import { expandedSharedMedia, isSharedMedia, type SharedMediaItem } from "./sharedMedia";

const NEAR_END = 6;

/** Shared photos and videos full screen, from the one picked back through everything older. */
export function SharedMediaDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly botName: string;
  /** What was on screen when one was picked. */
  readonly items: ReadonlyArray<SharedMediaItem>;
  readonly initialId: string;
  readonly onShowInConversation: (item: SharedContentItem) => void;
  readonly onClose: () => void;
}) {
  const { environmentId, projectId, botName } = props;
  const [opened] = useState(props.items);
  const all = useSharedContent({ environmentId, projectId, kind: "media" });
  const items = galleryItems(opened, all.items.filter(isSharedMedia));
  return (
    <ExpandedImageDialog
      stopAtEnds
      preview={{
        index: Math.max(
          0,
          opened.findIndex((item) => item.id === props.initialId),
        ),
        images: items.map((item) =>
          expandedSharedMedia(item, {
            environmentId,
            botName,
            onShowInConversation: () => props.onShowInConversation(item),
          }),
        ),
      }}
      onIndexChange={(index) => {
        if (index >= items.length - NEAR_END) all.loadMore();
      }}
      onClose={props.onClose}
    />
  );
}
