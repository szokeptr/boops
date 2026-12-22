import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { Artifact, EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { PinIcon } from "lucide-react";

import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";

import { BotAvatar } from "../bots/BotAvatar";
import { RelativeTime } from "../RelativeTime";
import { ArtifactThumbnail, useArtifactThumbnailUrls } from "./ArtifactThumbnail";
import { artifactThumbnailId } from "./artifactThumbnails";

export interface ArtifactTileProps {
  readonly environmentId: EnvironmentId;
  readonly artifact: Artifact;
  /** The bot that made it, shown where the tiles mix bots. */
  readonly bot?: BotRow | null | undefined;
  /** The machine it lives on, once there is more than one. */
  readonly machine?: string | null | undefined;
  /** Alone in its row, where a 4:3 capture would tower over what is around it. */
  readonly wide?: boolean;
  /** Opens it beside the conversation; without it the tile links to the artifact's page. */
  readonly onOpen?: (() => void) | undefined;
}

const TILE_CLASS_NAME =
  "group/tile flex w-full min-w-0 cursor-pointer flex-col gap-2 rounded-xl text-start outline-none";

/** A page a bot made: what it looks like, what it is called, and whose it is. */
export function ArtifactTile(props: ArtifactTileProps) {
  const { artifact, environmentId, bot } = props;
  const { resolvedTheme } = useTheme();
  const thumbnailId = artifactThumbnailId(artifact, resolvedTheme);
  const urls = useArtifactThumbnailUrls(environmentId, thumbnailId === null ? [] : [thumbnailId]);
  const content = (
    <>
      <span className="relative block">
        <ArtifactThumbnail
          url={thumbnailId === null ? null : (urls.get(thumbnailId) ?? null)}
          className={cn(
            props.wide && "aspect-video",
            "w-full rounded-xl transition-[border-color,translate] duration-200 group-hover/tile:-translate-y-0.5 group-hover/tile:border-foreground/25 motion-reduce:transition-none",
            "group-focus-visible/tile:border-ring group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-ring group-focus-visible/tile:ring-inset",
          )}
        />
        {artifact.pinnedAt ? (
          <span className="absolute end-2 top-2 flex size-6 items-center justify-center rounded-full bg-popover text-foreground shadow-sm ring-1 ring-border">
            <PinIcon aria-label="Pinned" className="size-3" />
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 items-center gap-2 px-0.5">
        {bot ? <BotAvatar avatar={bot.avatar} name={bot.name} status="idle" size={24} /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-sm">{artifact.title}</span>
          <span className="block truncate text-muted-foreground text-xs">
            {bot ? `${bot.name} · ` : null}
            <RelativeTime timestamp={artifact.updatedAt} />
            {props.machine ? ` · ${props.machine}` : null}
          </span>
        </span>
      </span>
    </>
  );
  return props.onOpen ? (
    <button type="button" className={TILE_CLASS_NAME} onClick={props.onOpen}>
      {content}
    </button>
  ) : (
    <Link
      to="/artifacts/$environmentId/$artifactId"
      params={{ environmentId, artifactId: artifact.id }}
      className={TILE_CLASS_NAME}
    >
      {content}
    </Link>
  );
}
