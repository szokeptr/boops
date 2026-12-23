import {
  sharedContentResource,
  sharedContentSenderName,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, SharedContentBody, SharedContentItem } from "@t3tools/contracts";

import type { ExpandedImageItem } from "../chat/ExpandedImagePreview";

export type SharedMediaItem = SharedContentItem & {
  readonly body: Extract<SharedContentBody, { readonly kind: "media" }>;
};

export type SharedRowItem = SharedContentItem & {
  readonly body: Exclude<SharedContentBody, { readonly kind: "media" }>;
};

export const isSharedMedia = (item: SharedContentItem): item is SharedMediaItem =>
  item.body.kind === "media";

export const isSharedRow = (item: SharedContentItem): item is SharedRowItem =>
  item.body.kind !== "media";

const whenFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Who shared something and when, such as "You, 12 Dec 2026, 14:20". */
export function sharedDetail(item: SharedContentItem, botName: string): string {
  return `${sharedContentSenderName(item.sender, botName)}, ${whenFormat.format(new Date(item.sharedAt))}`;
}

/** The photo or video as the full-screen viewer shows it. */
export function expandedSharedMedia(
  item: SharedMediaItem,
  options: {
    readonly environmentId: EnvironmentId;
    readonly botName: string;
    readonly onShowInConversation: () => void;
  },
): ExpandedImageItem {
  const { body } = item;
  const resource = sharedContentResource({ threadId: item.threadId, body });
  const src = body.source.type === "url" ? body.source.url : null;
  const name = body.caption ?? body.name;
  return {
    src,
    name,
    ...(body.mimeType === "image/*" ? {} : { mimeType: body.mimeType }),
    ...(body.mediaType === "video" ? { type: "video" as const } : {}),
    ...(src === null ? {} : { originalUrl: src }),
    detail: sharedDetail(item, options.botName),
    onShowInConversation: options.onShowInConversation,
    actionsSource: {
      kind: body.mediaType,
      name: body.name,
      src,
      ...(body.source.type === "path"
        ? { reference: { kind: "file" as const, path: body.source.path } }
        : src === null
          ? {}
          : { reference: { kind: "url" as const, url: src } }),
      ...(resource === null ? {} : { asset: { environmentId: options.environmentId, resource } }),
    },
  };
}
