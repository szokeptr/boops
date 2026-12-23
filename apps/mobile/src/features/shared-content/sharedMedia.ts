import {
  sharedContentResource,
  sharedContentSenderName,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, SharedContentBody, SharedContentItem } from "@t3tools/contracts";

import type { MediaActionsSource } from "../../lib/mediaActionsSource";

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

/** What sharing or saving a photo, video or file acts on. */
export function sharedActionsSource(
  environmentId: EnvironmentId,
  item: SharedContentItem,
): MediaActionsSource | undefined {
  const { body, threadId } = item;
  if (body.kind === "link") return undefined;
  const common = { name: body.name, mimeType: body.mimeType || "application/octet-stream" };
  const resource = sharedContentResource({ threadId, body });
  if (resource === null) {
    return body.source.type === "url" ? { ...common, uri: body.source.url } : undefined;
  }
  return { ...common, environmentId, threadId, resource };
}

/** When something was shared, as a list row shows it. */
export const sharedDay = (sharedAt: string) =>
  new Date(sharedAt).toLocaleDateString([], { day: "numeric", month: "short" });

/** Who shared it and when, for the viewer's title. */
export function sharedHeading(item: SharedContentItem, botName: string) {
  return {
    sender: sharedContentSenderName(item.sender, botName),
    when: new Date(item.sharedAt).toLocaleString([], {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  };
}
