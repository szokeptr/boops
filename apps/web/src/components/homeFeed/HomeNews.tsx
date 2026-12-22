import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { HomeFeedCardContent, HomeFeedTone } from "@t3tools/contracts";
import { furLookFor } from "@t3tools/shared/furAvatar";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CircleCheckIcon,
  PartyPopperIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";
import { useArtifacts } from "~/state/artifacts";
import type { HomeFeedEntry } from "~/state/homeFeed";

import { ArtifactThumbnail, useArtifactThumbnailUrls } from "../artifacts/ArtifactThumbnail";
import { artifactThumbnailId } from "../artifacts/artifactThumbnails";
import { BotAvatar } from "../bots/BotAvatar";
import { RelativeTime } from "../RelativeTime";
import { HomeRowActions } from "./HomeCardMenu";
import type { HomeCardActions } from "./homeFeedActions";
import { linkDomain, sparkline } from "./homeFeed.logic";
import { homeFeedCardAnchor } from "./useChecklistTicks";

const TONES: Record<HomeFeedTone, ReactNode> = {
  info: null,
  warning: <TriangleAlertIcon className="size-4 text-warning-foreground" />,
  success: <CircleCheckIcon className="size-4 text-success-foreground" />,
  celebrate: <PartyPopperIcon className="size-4 text-primary" />,
};

const ROW_TARGET =
  "block w-full cursor-pointer rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

interface NewsProps {
  readonly entry: HomeFeedEntry;
  readonly bot: BotRow | null;
  readonly actions: HomeCardActions;
}

function Face(props: { readonly bot: BotRow | null; readonly size: number }) {
  const { bot } = props;
  return (
    <BotAvatar
      avatar={bot?.avatar ?? null}
      name={bot?.name ?? "A bot"}
      status={bot === null || bot.status === "hatching" ? "idle" : bot.status}
      size={props.size}
    />
  );
}

/** Something to read, said by its bot: a note, a link, or a digest. */
export function HomeNoteRow(props: NewsProps) {
  const { entry, bot, actions } = props;
  const { content } = entry.card;
  const tone = content.type === "note" && content.tone ? TONES[content.tone] : null;
  const url = content.type === "link" ? content.url : null;
  const body = "body" in content ? content.body : undefined;
  const text = (
    <>
      <span className="flex gap-1.5 text-pretty font-semibold text-sm leading-snug">
        {tone ? <span className="flex h-lh shrink-0 items-center">{tone}</span> : null}
        <span className="min-w-0">{content.title}</span>
      </span>
      {body ? (
        <span className="mt-1 block whitespace-pre-wrap text-pretty text-foreground/75 text-sm">
          {body}
        </span>
      ) : null}
      <span className="mt-1.5 block truncate text-muted-foreground text-xs">
        {bot?.name ?? "A bot"} · <RelativeTime compact timestamp={entry.card.updatedAt} />
        {url === null ? null : ` · ${linkDomain(url)}`}
      </span>
    </>
  );
  return (
    <li
      id={homeFeedCardAnchor(entry)}
      data-bot-greets=""
      className="group/row relative -mx-3 flex items-start gap-3 rounded-2xl p-3 transition-colors target:bg-accent/70 hover:bg-accent/50"
    >
      <Face bot={bot} size={36} />
      <div className="min-w-0 flex-1">
        {url !== null ? (
          <a href={url} target="_blank" rel="noreferrer noopener" className={ROW_TARGET}>
            {text}
          </a>
        ) : bot === null ? (
          text
        ) : (
          <button type="button" className={ROW_TARGET} onClick={() => void actions.openBot(bot)}>
            {text}
          </button>
        )}
        {content.type === "digest" ? <DigestEntries content={content} /> : null}
      </div>
      <div className="absolute end-1.5 top-1.5 rounded-lg bg-popover opacity-0 shadow-sm ring-1 ring-border transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
        <HomeRowActions entry={entry} bot={bot} actions={actions} />
      </div>
    </li>
  );
}

function DigestEntries(props: {
  readonly content: Extract<HomeFeedCardContent, { type: "digest" }>;
}) {
  return (
    <ul className="mt-2 divide-y divide-border/70 border-border/70 border-t">
      {props.content.entries.map(({ title, body, url }) => {
        const text = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-pretty font-medium text-sm">{title}</span>
              {body ? (
                <span className="mt-0.5 block text-pretty text-foreground/75 text-xs">{body}</span>
              ) : null}
            </span>
            {url ? (
              <ArrowUpRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            ) : null}
          </>
        );
        return (
          <li key={`${title}:${url ?? ""}`}>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                className="flex items-start gap-2 rounded-md py-2 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                {text}
              </a>
            ) : (
              <div className="flex items-start gap-2 py-2">{text}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const TILE =
  "flex min-h-36 w-full cursor-pointer flex-col rounded-2xl bg-card p-3.5 text-start text-card-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** A number or a page at a glance, two to a row. */
export function HomeTile(props: NewsProps) {
  const { entry, bot, actions } = props;
  const { content } = entry.card;
  if (content.type !== "metric" && content.type !== "artifact") return null;
  return (
    <li id={homeFeedCardAnchor(entry)} data-bot-greets="" className="group/row relative min-w-0">
      {content.type === "metric" ? (
        <button
          type="button"
          className={TILE}
          disabled={bot === null}
          onClick={() => bot && void actions.openBot(bot)}
        >
          <span className="line-clamp-2 font-medium text-foreground/75 text-xs">
            {content.title}
          </span>
          <span className="mt-0.5 truncate font-bold text-3xl tabular-nums tracking-tight">
            {content.value}
          </span>
          {content.points ? (
            <Spark
              points={content.points}
              color={bot ? furLookFor(bot.avatar, bot.name).coat : undefined}
            />
          ) : null}
          <TileFoot bot={bot}>{content.change ?? content.body ?? ""}</TileFoot>
        </button>
      ) : (
        <Link
          to="/artifacts/$environmentId/$artifactId"
          params={{ environmentId: entry.environmentId, artifactId: content.artifactId }}
          className={TILE}
        >
          <TileThumbnail entry={entry} artifactId={content.artifactId} />
          <TileFoot bot={bot} strong>
            {content.title}
          </TileFoot>
        </Link>
      )}
      <div className="absolute end-1.5 top-1.5 rounded-lg bg-popover opacity-0 shadow-sm ring-1 ring-border transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
        <HomeRowActions entry={entry} bot={bot} actions={actions} />
      </div>
    </li>
  );
}

function TileFoot(props: {
  readonly bot: BotRow | null;
  readonly strong?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <span className="mt-auto flex w-full items-end gap-2 pt-2.5">
      <span
        className={cn(
          "line-clamp-3 min-w-0 flex-1 text-xs",
          props.strong ? "font-semibold" : "text-foreground/75 tabular-nums",
        )}
      >
        {props.children}
      </span>
      {props.bot ? <Face bot={props.bot} size={32} /> : null}
    </span>
  );
}

function TileThumbnail(props: { readonly entry: HomeFeedEntry; readonly artifactId: string }) {
  const { resolvedTheme } = useTheme();
  const { environmentId } = props.entry;
  const { artifacts } = useArtifacts(environmentId);
  const artifact = artifacts.find((candidate) => candidate.id === props.artifactId) ?? null;
  const thumbnailId = artifact === null ? null : artifactThumbnailId(artifact, resolvedTheme);
  const urls = useArtifactThumbnailUrls(environmentId, thumbnailId === null ? [] : [thumbnailId]);
  return (
    <ArtifactThumbnail
      url={thumbnailId === null ? null : (urls.get(thumbnailId) ?? null)}
      className="w-full rounded-lg"
    />
  );
}

const SPARK_WIDTH = 160;
const SPARK_HEIGHT = 26;

function Spark(props: {
  readonly points: ReadonlyArray<number>;
  readonly color: string | undefined;
}) {
  const line = sparkline(props.points, SPARK_WIDTH, SPARK_HEIGHT);
  if (line === null) return null;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      preserveAspectRatio="none"
      className="mt-2 h-7 w-full overflow-visible text-foreground"
    >
      <polyline
        points={line.line}
        fill="none"
        stroke={props.color ?? "currentColor"}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
