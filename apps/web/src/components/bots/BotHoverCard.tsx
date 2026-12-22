import {
  type BotConversationTab,
  type BotRow,
  botAttention,
} from "@t3tools/client-runtime/state/bot-list";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { Artifact } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { HistoryIcon, Settings2Icon, SquarePenIcon } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";
import { registerCommands } from "../../shortcuts/dispatcher";
import { ArtifactThumbnail, useArtifactThumbnailUrls } from "../artifacts/ArtifactThumbnail";
import { artifactThumbnailId } from "../artifacts/artifactThumbnails";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { PreviewCard, PreviewCardPopup } from "../ui/preview-card";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { foldedConversations } from "./botPlaces.logic";
import { type BotQuestion, useBotPlaces, useBotQuestion, useBotSettingsKey } from "./botPlaces";
import { coatStyle } from "./botRowPresentation";
import { BOT_ATTENTION_DOT, BotStatusLabel } from "./BotStatusLabel";
import { BotStatusLine } from "./BotStatusLine";
import type { useBotHoverCard } from "./useBotHoverCard";

const CARD_ARTIFACTS = 3;

const CARD_ROW_CLASS =
  "flex w-full min-w-0 cursor-pointer items-center rounded-lg px-2 text-start text-sm outline-none transition-colors duration-100 hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** What a closed bot has, beside its row: its question, conversations and artifacts. */
export function BotHoverCard(props: {
  readonly state: ReturnType<typeof useBotHoverCard>;
  readonly rows: ReadonlyArray<BotRow>;
  /** The machine a bot is on, where that is worth saying. */
  readonly machineOf: (row: BotRow) => string | null;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { card, open, close, cardProps } = props.state;
  const row = card === null ? undefined : props.rows.find((bot) => bot.key === card.key);
  // Focus goes back to where the keyboard came from; a pointer's never left.
  const dismiss = () => {
    if (card?.focused) card.anchor.querySelector<HTMLElement>("a, button")?.focus();
    close();
  };
  return (
    <PreviewCard
      open={open && row !== undefined}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      {card === null || row === undefined ? null : (
        <PreviewCardPopup
          anchor={card.anchor}
          side="right"
          align="start"
          alignOffset={-6}
          sideOffset={8}
          size="lg"
          {...cardProps}
        >
          <CardBody
            key={row.key}
            row={row}
            machine={props.machineOf(row)}
            focused={card.focused}
            onDismiss={dismiss}
            onNavigate={() => {
              close();
              props.onNavigate?.();
            }}
          />
        </PreviewCardPopup>
      )}
    </PreviewCard>
  );
}

const cardItems = (card: Element) => [...card.querySelectorAll<HTMLElement>("a, button")];

function CardBody(props: {
  readonly row: BotRow;
  readonly machine: string | null;
  readonly focused: boolean;
  readonly onDismiss: () => void;
  readonly onNavigate: () => void;
}) {
  const { row, focused, onDismiss, onNavigate } = props;
  const places = useBotPlaces(row, null);
  const question = useBotQuestion(row);
  const newConversation = useNewThreadHandler();
  const side = foldedConversations(places.side, null);
  const attach = (node: HTMLDivElement | null) => {
    if (node === null) return undefined;
    if (focused && !node.contains(document.activeElement)) {
      node.querySelector<HTMLElement>("ul a, a")?.focus({ preventScroll: true });
    }
    // Esc is for the card before it is for the chat behind it.
    return registerCommands(
      {},
      {
        capture: true,
        onKeyDown: (event) => {
          if (event.key !== "Escape") return false;
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
          return true;
        },
      },
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const items = cardItems(event.currentTarget);
      const index = items.indexOf(document.activeElement as HTMLElement);
      items[(index + step + items.length) % items.length]?.focus();
    }
    // The card hangs outside the list, so Tab would leave from the end of the page.
    if (event.key === "ArrowLeft" || event.key === "Tab") {
      event.preventDefault();
      onDismiss();
    }
  };
  return (
    <div
      ref={attach}
      role="group"
      aria-label={`${row.name}’s conversations and artifacts`}
      data-bot-card=""
      style={coatStyle(row)}
      className="flex w-80 flex-col p-1.5 transition-opacity duration-150 starting:opacity-0"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-start justify-between gap-2 px-2 pt-1.5 pb-1.5">
        <div className="min-w-0">
          <p className="truncate font-semibold text-base tracking-tight">{row.name}</p>
          <p className="truncate text-muted-foreground text-xs">
            <BotStatusLine row={row} />
            {props.machine === null ? null : ` · on ${props.machine}`}
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={`New conversation with ${row.name}`}
                onClick={() => {
                  onNavigate();
                  void newConversation(scopeProjectRef(row.environmentId, row.projectId));
                }}
              />
            }
          >
            <SquarePenIcon />
          </TooltipTrigger>
          <TooltipPopup side="top">New conversation</TooltipPopup>
        </Tooltip>
      </div>
      {question === null ? null : (
        <CardQuestion row={row} question={question} onNavigate={onNavigate} />
      )}
      <ul aria-label="Conversations" className="flex list-none flex-col">
        {[...(places.main ? [places.main] : []), ...side].map((tab) => (
          <CardConversation key={tab.threadId} row={row} tab={tab} onNavigate={onNavigate} />
        ))}
        {side.length < places.side.length && places.main ? (
          <li>
            {/* Opening the bot lists them all under it. */}
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: row.environmentId, threadId: places.main.threadId }}
              className={cn(CARD_ROW_CLASS, "h-7 text-muted-foreground text-xs")}
              onClick={onNavigate}
            >
              {places.side.length - side.length} more
            </Link>
          </li>
        ) : null}
      </ul>
      {places.artifacts.length > 0 ? (
        <CardArtifacts
          row={row}
          artifacts={places.artifacts.slice(0, CARD_ARTIFACTS)}
          onNavigate={onNavigate}
        />
      ) : null}
      <CardFooter row={row} activity={places.activity.length} onNavigate={onNavigate} />
    </div>
  );
}

function CardQuestion(props: {
  readonly row: BotRow;
  readonly question: BotQuestion;
  readonly onNavigate: () => void;
}) {
  const { row, question } = props;
  const shared = {
    "aria-label": `Waiting for you: ${question.title}`,
    className:
      "mb-1 flex items-start gap-2 rounded-xl bg-(--bot-coat)/16 px-2 py-2 text-sm outline-none transition-colors hover:bg-(--bot-coat)/26 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
    onClick: props.onNavigate,
    children: (
      <>
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />
        <span className="line-clamp-3 text-pretty font-medium">{question.title}</span>
      </>
    ),
  };
  return question.on === "home" ? (
    <Link to="/" hash={question.hash} {...shared} />
  ) : (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: row.environmentId, threadId: question.threadId }}
      {...shared}
    />
  );
}

function CardConversation(props: {
  readonly row: BotRow;
  readonly tab: BotConversationTab;
  readonly onNavigate: () => void;
}) {
  const { row, tab } = props;
  const attention = botAttention(tab);
  // The shell only previews the bot's own words; the row knows the main one's last either way.
  const preview = tab.main
    ? row.lastMessagePreview === null
      ? "No messages yet"
      : `${row.lastMessageFromUser ? "You: " : ""}${row.lastMessagePreview}`
    : (tab.preview ?? "No reply yet");
  return (
    <li>
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: tab.environmentId, threadId: tab.threadId }}
        className={cn(CARD_ROW_CLASS, "flex-col items-stretch py-1.5")}
        onClick={props.onNavigate}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              attention === null ? "font-medium" : "font-semibold",
            )}
          >
            {tab.main ? "Chat" : tab.title}
          </span>
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
            <RelativeTime compact timestamp={tab.lastActivityAt} />
          </span>
          {attention === null ? null : (
            <span
              role="img"
              aria-label={BOT_ATTENTION_DOT[attention].label}
              className={cn(
                "size-1.5 shrink-0 self-center rounded-full",
                BOT_ATTENTION_DOT[attention].className,
              )}
            />
          )}
        </span>
        <span className="flex min-w-0 text-muted-foreground text-xs">
          {tab.status === "idle" ? (
            <span className="truncate">{preview}</span>
          ) : (
            <BotStatusLabel status={tab.status} />
          )}
        </span>
      </Link>
    </li>
  );
}

function CardArtifacts(props: {
  readonly row: BotRow;
  readonly artifacts: ReadonlyArray<Artifact>;
  readonly onNavigate: () => void;
}) {
  const { row, artifacts } = props;
  const { resolvedTheme } = useTheme();
  const thumbnails = artifacts.map((artifact) => artifactThumbnailId(artifact, resolvedTheme));
  const urls = useArtifactThumbnailUrls(
    row.environmentId,
    thumbnails.filter((id) => id !== null),
  );
  return (
    <>
      <p className="px-2 pt-2.5 pb-1 font-medium text-muted-foreground text-xs">Artifacts</p>
      <ul aria-label="Artifacts" className="flex list-none flex-col">
        {artifacts.map((artifact, index) => {
          const thumbnail = thumbnails[index] ?? null;
          return (
            <li key={artifact.id}>
              <Link
                to="/artifacts/$environmentId/$artifactId"
                params={{ environmentId: row.environmentId, artifactId: artifact.id }}
                className={cn(CARD_ROW_CLASS, "gap-2.5 py-1.5")}
                onClick={props.onNavigate}
              >
                <ArtifactThumbnail
                  className="w-12"
                  url={thumbnail === null ? null : (urls.get(thumbnail) ?? null)}
                />
                <span className="min-w-0 flex-1 truncate font-medium">{artifact.title}</span>
                <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                  <RelativeTime compact timestamp={artifact.updatedAt} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const CARD_ACTION_CLASS = cn(
  CARD_ROW_CLASS,
  "h-8 flex-1 justify-center gap-2 font-medium text-foreground/85",
);

function CardFooter(props: {
  readonly row: BotRow;
  readonly activity: number;
  readonly onNavigate: () => void;
}): ReactNode {
  const { row } = props;
  const settingsKey = useBotSettingsKey(row);
  return (
    <div className="mt-1.5 flex items-center gap-1 border-t pt-1.5">
      <Link
        to="/bots/$environmentId/$projectId/activity"
        params={{ environmentId: row.environmentId, projectId: row.projectId }}
        className={CARD_ACTION_CLASS}
        onClick={props.onNavigate}
      >
        <HistoryIcon aria-hidden className="size-4 opacity-70" />
        Activity
        {props.activity > 0 ? (
          <span className="text-muted-foreground text-xs tabular-nums">{props.activity}</span>
        ) : null}
      </Link>
      {settingsKey === null ? null : (
        <Link
          to="/projects/$projectKey"
          params={{ projectKey: settingsKey }}
          className={CARD_ACTION_CLASS}
          onClick={props.onNavigate}
        >
          <Settings2Icon aria-hidden className="size-4 opacity-70" />
          Settings
        </Link>
      )}
    </div>
  );
}
