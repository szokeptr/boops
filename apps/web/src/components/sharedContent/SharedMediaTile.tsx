import {
  sharedContentResource,
  sharedMediaLabel,
  sharedVideoLength,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId } from "@t3tools/contracts";
import { ImageOffIcon, PlayIcon } from "lucide-react";
import { useState } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { AttachmentImage } from "../media/AttachmentImage";
import type { SharedMediaItem } from "./sharedMedia";

/** A square still of a shared photo or video. */
export function SharedMediaTile(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SharedMediaItem;
  readonly botName: string;
  readonly onOpen: () => void;
  readonly className?: string;
}) {
  const { environmentId, item } = props;
  const { body } = item;
  const video = body.mediaType === "video";
  const resource = sharedContentResource({ threadId: item.threadId, body });
  const thumbnail = useAssetUrlState(
    environmentId,
    resource === null ? null : { ...resource, thumbnail: true },
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src =
    body.source.type === "url"
      ? video
        ? null
        : body.source.url
      : thumbnail._tag === "Success"
        ? thumbnail.url
        : null;
  const failed =
    (src !== null && src === failedSrc) || (resource !== null && thumbnail._tag === "Failure");
  return (
    <button
      type="button"
      aria-label={sharedMediaLabel(item, props.botName)}
      onClick={props.onOpen}
      className={cn(
        "group/tile relative block aspect-square w-full min-w-0 cursor-pointer overflow-hidden rounded-lg outline-none",
        // A video without a still would otherwise look like an empty box.
        video ? "bg-black/80" : "bg-muted",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-foreground/8 after:ring-inset focus-visible:after:ring-2 focus-visible:after:ring-ring",
        props.className,
      )}
    >
      {src !== null && !failed ? (
        <AttachmentImage
          key={src}
          name={body.name}
          mimeType={video ? "image/jpeg" : body.mimeType}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover transition-opacity duration-150 group-hover/tile:opacity-88 motion-reduce:transition-none"
          onError={() => setFailedSrc(src)}
        />
      ) : failed && !video ? (
        <span className="flex size-full items-center justify-center text-muted-foreground/70">
          <ImageOffIcon aria-hidden className="size-5" />
        </span>
      ) : null}
      {video ? (
        <span className="absolute bottom-1.5 left-1.5 flex h-4.5 items-center gap-1 rounded-full bg-black/55 px-1.5 font-medium text-2xs text-white tabular-nums">
          <PlayIcon aria-hidden className="size-2 fill-current" />
          {item.durationMs === null ? null : sharedVideoLength(item.durationMs)}
        </span>
      ) : null}
    </button>
  );
}
