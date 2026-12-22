import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { type BotRow, botAttention } from "@t3tools/client-runtime/state/bot-list";
import { Link } from "@tanstack/react-router";
import {
  HistoryIcon,
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  PlusIcon,
  SearchIcon,
  Settings2Icon,
  SquarePenIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useAllEnvironmentArtifacts } from "../../state/artifacts";
import { ArtifactTile } from "../artifacts/ArtifactTile";
import { BotAvatar } from "../bots/BotAvatar";
import { botRowLabel, coatStyle } from "../bots/BotList";
import { BOT_ATTENTION_DOT } from "../bots/BotStatusLabel";
import { botRowAvatarStatus, BotStatusLine } from "../bots/BotStatusLine";
import { useBotRoster } from "../bots/useBotRoster";
import {
  createPreviewCardHandle,
  PreviewCard,
  PreviewCardPopup,
  PreviewCardTrigger,
} from "../ui/preview-card";
import { Button } from "../ui/button";
import { MenuItem } from "../ui/menu";
import { useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { openCreateBotDialog } from "../CreateBotDialog";
import { feetOf } from "../homeFeed/HomeLine";
import { BotConversations } from "./BotPieces";
import { Everyone } from "./Everyone";
import { setEveryoneOpen } from "./everyoneStore";
import { standing } from "./nav.logic";
import {
  NavButton,
  NavFloatingNotices,
  NavSettingsMenu,
  NavUpdate,
  useShortcutLabel,
} from "./NavControls";
import {
  type NavPlace,
  useBotPlaces,
  useBotQuestion,
  useBotSettingsKey,
  useNavPlace,
  useWaitingBots,
} from "./navPlace";

const FACE_SLOT_PX = 58;
/** The window's controls, the places and the tools either side of the faces. */
const RESERVED_PX = { wide: 640, narrow: 500 };
/** `ms-3.5`, before each of the user's sections after the first. */
const SECTION_GAP_PX = 14;
/** Tailwind's `xl`, below which Home and Artifacts drop their names. */
const WIDE_FROM_PX = 1280;
/** Reaching for the window's edge or its buttons should not bring the shelf down. */
const OPEN_AFTER_MS = 180;
const CLOSE_AFTER_MS = 220;

const subscribeToWidth = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

const cardHandle = createPreviewCardHandle<BotRow>();

/** C: no sidebar. The bots stand along the window's top edge, each with a card of what it has. */
export function Shelf() {
  const sidebar = useSidebar();
  // Narrow windows start with it showing too; the same shortcut hides it.
  const shown = sidebar.isMobile ? !sidebar.openMobile : sidebar.open;
  const [peeking, setPeeking] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const roster = useBotRoster(undefined, { navigation: true });
  const place = useNavPlace();
  const waiting = useWaitingBots();
  const width = useSyncExternalStore(subscribeToWidth, () => window.innerWidth);
  const environments = useAllEnvironmentArtifacts();
  const groups = [
    roster.pinned,
    ...roster.organized.sections.map((entry) => entry.items.map((item) => item.row)),
    roster.unsorted,
  ];
  const rows = groups.flat();
  const room = Math.max(
    1,
    Math.floor(
      (width -
        (width >= WIDE_FROM_PX ? RESERVED_PX.wide : RESERVED_PX.narrow) -
        SECTION_GAP_PX * (groups.filter((group) => group.length > 0).length - 1)) /
        FACE_SLOT_PX,
    ),
  );
  // Whoever stands there stays until the room runs out, so going somewhere never reshuffles them.
  const [stood, setStood] = useState<ReadonlySet<string>>(new Set());
  const faces = standing(rows, room, {
    openKey: place.botKey,
    waits: (key) => waiting.has(key),
    stood,
  });
  if (faces.size !== stood.size || [...faces].some((key) => !stood.has(key))) setStood(faces);
  const hidden = rows.filter((row) => !faces.has(row.key));
  const open = rows.find((row) => row.key === place.botKey) ?? null;
  const peek = (next: boolean) => {
    window.clearTimeout(timer.current);
    if (next && peeking) return;
    if (next) timer.current = window.setTimeout(() => setPeeking(true), OPEN_AFTER_MS);
    else timer.current = window.setTimeout(() => setPeeking(false), CLOSE_AFTER_MS);
  };
  const visible = shown || peeking;
  return (
    <>
      {shown ? null : (
        <div
          aria-hidden
          className="fixed top-0 right-0 left-(--workspace-controls-left) z-[60] h-1.5 [-webkit-app-region:no-drag]"
          onPointerEnter={() => peek(true)}
          onPointerLeave={() => peek(false)}
        />
      )}
      <header
        {...workspaceAreaProps("sidebar", 0, "Bots")}
        role="navigation"
        aria-label="Bots"
        data-app-sidebar=""
        data-shelf={shown ? "shown" : "hidden"}
        inert={!visible}
        className={cn(
          "drag-region fixed inset-x-0 top-0 grid h-14.5 grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] items-center gap-3 border-sidebar-border border-b bg-(--nav-surface) text-sidebar-foreground surface-grain",
          "[[data-panel-animations=true]_&]:motion-safe:transition-[translate] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration)",
          shown ? "z-20" : "z-[60] shadow-xl",
          // Past its own height, since the bots' feet dip below the edge.
          !visible && "-translate-y-[calc(100%+1rem)] shadow-none",
        )}
        onPointerEnter={shown ? undefined : () => peek(true)}
        onPointerLeave={shown ? undefined : () => peek(false)}
      >
        <div className="flex h-13 items-center gap-1 self-start ps-(--nav-shelf-start) [&>*]:[-webkit-app-region:no-drag]">
          <ShelfPlace
            to="/"
            icon={HouseIcon}
            label="Home"
            active={place.page === "home"}
            waiting={waiting.size}
          />
          {environments.some((environment) => environment.allowed) ? (
            <ShelfPlace
              to="/artifacts"
              icon={LayoutGridIcon}
              label="Artifacts"
              active={place.page === "artifacts"}
              waiting={0}
            />
          ) : null}
        </div>
        <ul
          aria-label="Bots"
          className="flex h-full min-w-0 list-none items-end gap-0.5 [-webkit-app-region:no-drag]"
        >
          {groups.map((group, index) => {
            const standingHere = group.filter((row) => faces.has(row.key));
            return standingHere.map((row, position) => (
              <ShelfBot
                key={row.key}
                row={row}
                // The user's sections stand a little apart.
                apart={
                  position === 0 &&
                  groups.slice(0, index).some((other) => other.some((bot) => faces.has(bot.key)))
                }
                active={place.botKey === row.key}
                waiting={waiting.has(row.key)}
                jumpLabel={roster.jumpLabelByKey.get(row.key) ?? null}
                onOpen={() => void roster.openBot(row)}
                onContextMenu={(event) => void roster.showContextMenu(row, event)}
              />
            ));
          })}
          {rows.length === 0 ? (
            <li className="flex h-13 items-center self-start">
              <Button variant="outline" size="sm" onClick={openCreateBotDialog}>
                <PlusIcon />
                New bot
              </Button>
            </li>
          ) : (
            <li className="flex h-13 items-center self-start ps-1.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={
                        hidden.length > 0 ? `Everyone, ${hidden.length} more` : "Everyone"
                      }
                      className="flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-full bg-foreground/[0.06] px-2.5 font-medium text-sidebar-muted-foreground text-xs tabular-nums outline-none transition-colors hover:bg-foreground/10 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      onClick={() => setEveryoneOpen(true)}
                    />
                  }
                >
                  {hidden.length > 0 ? `+${hidden.length}` : "All"}
                  {hidden.some((row) => waiting.has(row.key)) ? (
                    <span aria-hidden className="ms-1.5 size-2 rounded-full bg-warning" />
                  ) : null}
                </TooltipTrigger>
                <TooltipPopup side="bottom">Everyone</TooltipPopup>
              </Tooltip>
            </li>
          )}
        </ul>
        <div className="flex h-13 items-center justify-end gap-0.5 self-start pe-(--workspace-controls-right) [&>*]:[-webkit-app-region:no-drag]">
          <SearchTool />
          <NavSettingsMenu side="bottom">
            <MenuItem onClick={openCreateBotDialog}>
              <PlusIcon />
              New bot
            </MenuItem>
            <MenuItem onClick={() => setEveryoneOpen(true)}>
              <UsersRoundIcon />
              Everyone
            </MenuItem>
          </NavSettingsMenu>
          <NavUpdate />
        </div>
      </header>
      {shown && open !== null ? (
        <div
          aria-hidden
          style={coatStyle(open)}
          className="pointer-events-none fixed inset-x-0 top-(--nav-shelf-height) z-10 h-(--workspace-topbar-height) bg-linear-to-b from-(--bot-coat)/14 to-transparent"
        />
      ) : null}
      <PreviewCard handle={cardHandle}>
        {({ payload }) =>
          payload === undefined ? null : (
            <PreviewCardPopup side="bottom" align="center" sideOffset={4} size="lg">
              <BotCard
                key={payload.key}
                row={payload}
                place={place}
                onNavigate={() => cardHandle.close()}
              />
            </PreviewCardPopup>
          )
        }
      </PreviewCard>
      <Everyone roster={roster} place={place} />
      <NavFloatingNotices />
    </>
  );
}

function SearchTool() {
  return (
    <NavButton
      label="Search"
      shortcut={useShortcutLabel("commandPalette.toggle")}
      onClick={() => openCommandPalette()}
    >
      <SearchIcon />
    </NavButton>
  );
}

function ShelfPlace(props: {
  readonly to: "/" | "/artifacts";
  readonly icon: LucideIcon;
  readonly label: string;
  readonly active: boolean;
  readonly waiting: number;
}) {
  const Icon = props.icon;
  return (
    <Link
      to={props.to}
      className="flex h-8 items-center gap-2 rounded-lg px-2.5 font-medium text-sidebar-foreground/75 text-sm outline-hidden transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[active=true]:bg-sidebar-row-active data-[active=true]:text-sidebar-foreground data-[active=true]:shadow-xs"
      data-active={props.active}
      aria-current={props.active ? "page" : undefined}
      aria-label={props.waiting > 0 ? `${props.label}, ${props.waiting} waiting` : props.label}
    >
      <Icon aria-hidden className="size-4.5" />
      <span className="max-xl:sr-only">{props.label}</span>
      {props.waiting > 0 ? (
        <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-warning px-1.25 font-semibold text-2xs text-black tabular-nums">
          {props.waiting}
        </span>
      ) : null}
    </Link>
  );
}

const FACE_PX = 54;
/** How far the feet dip past the shelf's edge, so a bot stands on it. */
const STANCE_PX = 1;

function ShelfBot(props: {
  readonly row: BotRow;
  readonly apart: boolean;
  readonly active: boolean;
  readonly waiting: boolean;
  readonly jumpLabel: string | null;
  readonly onOpen: () => void;
  readonly onContextMenu: (event: MouseEvent) => void;
}) {
  const { row, active } = props;
  // Open, its own tabs say which conversation is new.
  const attention = props.waiting ? "needs-you" : active ? null : botAttention(row);
  const shared = {
    className: cn(
      "group/face relative flex h-13.5 w-14.5 cursor-pointer items-end justify-center rounded-t-2xl outline-hidden transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active &&
        "bg-(--bot-coat)/30 hover:bg-(--bot-coat)/30 dark:bg-(--bot-coat)/26 dark:hover:bg-(--bot-coat)/26",
    ),
    style: coatStyle(row),
    "aria-label": botRowLabel(row),
    onContextMenu: props.onContextMenu,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      cardHandle.open(event.currentTarget.id);
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("[data-bot-card] a, [data-bot-card] button")?.focus(),
      );
    },
    children: (
      <>
        <span
          className="relative flex"
          style={{ transform: `translateY(${FACE_PX * feetOf(row) + STANCE_PX}px)` }}
        >
          <BotAvatar
            avatar={row.avatar}
            name={row.name}
            size={FACE_PX}
            {...botRowAvatarStatus(row)}
          />
          {attention === null ? null : (
            <span
              aria-hidden
              className={cn(
                "absolute end-1.5 top-2 rounded-full ring-2 ring-(--nav-surface)",
                attention === "needs-you" ? "size-3" : "size-2",
                BOT_ATTENTION_DOT[attention].className,
              )}
            />
          )}
        </span>
        {/* The name comes at once; the card, over the same spot, waits for the pointer to rest. */}
        <span
          aria-hidden
          className={cn(
            "-translate-x-1/2 pointer-events-none absolute top-full left-1/2 z-10 mt-1.5 rounded-md bg-popover px-2 py-1 font-medium text-popover-foreground text-xs whitespace-nowrap opacity-0 shadow-md ring-1 ring-border transition-opacity duration-100 group-hover/face:opacity-100 group-hover/face:delay-75",
            props.jumpLabel !== null && "opacity-100",
          )}
        >
          {props.jumpLabel ?? row.name}
        </span>
      </>
    ),
  };
  return (
    <li data-bot-greets="" className={cn("shrink-0", props.apart && "ms-3.5")}>
      <PreviewCardTrigger
        id={`shelf-bot:${row.key}`}
        handle={cardHandle}
        payload={row}
        delay={480}
        closeDelay={160}
        render={
          row.mainThreadId === null ? (
            <button type="button" {...shared} onClick={props.onOpen} />
          ) : (
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: row.environmentId, threadId: row.mainThreadId }}
              aria-current={active ? "page" : undefined}
              {...shared}
            />
          )
        }
      />
    </li>
  );
}

const CARD_ARTIFACTS = 3;

/** Everything a bot has, one click from the shelf. */
function BotCard(props: {
  readonly row: BotRow;
  readonly place: NavPlace;
  readonly onNavigate: () => void;
}) {
  const { row, place, onNavigate } = props;
  const places = useBotPlaces(row, place.threadId);
  const artifacts = places.artifacts.slice(0, CARD_ARTIFACTS);
  const question = useBotQuestion(row);
  const newConversation = useNewThreadHandler();
  return (
    <div data-bot-card="" style={coatStyle(row)} className="flex w-88 flex-col p-2">
      <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-2">
        <div className="min-w-0">
          <p className="truncate font-bold text-base tracking-tight">{row.name}</p>
          <p className="truncate text-muted-foreground text-xs">
            <BotStatusLine row={row} />
          </p>
        </div>
        <NavButton
          label="New conversation"
          onClick={() => {
            onNavigate();
            void newConversation(scopeProjectRef(row.environmentId, row.projectId));
          }}
        >
          <SquarePenIcon />
        </NavButton>
      </div>
      {question ? (
        <Link
          to="/"
          hash={question.hash}
          aria-label={`Waiting for you: ${question.title}`}
          className="mx-1 mb-1.5 flex items-start gap-2 rounded-xl bg-(--bot-coat)/14 px-2.5 py-2 text-sm outline-none transition-colors hover:bg-(--bot-coat)/22 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={onNavigate}
        >
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />
          <span className="line-clamp-2 text-pretty font-medium">{question.title}</span>
        </Link>
      ) : null}
      <ul aria-label="Conversations" className="flex list-none flex-col gap-px">
        <BotConversations
          row={row}
          places={places}
          openThreadId={place.threadId}
          onNavigate={onNavigate}
        />
      </ul>
      {places.artifacts.length > 0 ? (
        <ul
          className={cn(
            "grid list-none gap-2.5 px-2 pt-3",
            artifacts.length === 2 && "grid-cols-2",
            artifacts.length === 3 && "grid-cols-3",
          )}
          onClick={onNavigate}
        >
          {artifacts.map((artifact) => (
            <li key={artifact.id} className="min-w-0">
              <ArtifactTile
                environmentId={row.environmentId}
                // Small as these are, a pin would cover what tells them apart.
                artifact={{ ...artifact, pinnedAt: null }}
                wide={artifacts.length === 1}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <CardFooter row={row} activity={places.activity.length} onNavigate={onNavigate} />
    </div>
  );
}

function CardFooter(props: {
  readonly row: BotRow;
  readonly activity: number;
  readonly onNavigate: () => void;
}): ReactNode {
  const { row } = props;
  return (
    <div className="mt-3.5 flex items-center gap-1 border-t px-1 pt-2">
      <Link
        to="/bots/$environmentId/$projectId/activity"
        params={{ environmentId: row.environmentId, projectId: row.projectId }}
        className={CARD_LINK_CLASS}
        onClick={props.onNavigate}
      >
        <HistoryIcon aria-hidden className="size-4 opacity-70" />
        Activity
        {props.activity > 0 ? (
          <span className="text-muted-foreground text-xs tabular-nums">{props.activity}</span>
        ) : null}
      </Link>
      <BotSettingsLink row={row} onNavigate={props.onNavigate}>
        <Settings2Icon aria-hidden className="size-4 opacity-70" />
        Settings
      </BotSettingsLink>
    </div>
  );
}

const CARD_LINK_CLASS =
  "flex h-8 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg font-medium text-foreground/85 text-sm outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function BotSettingsLink(props: {
  readonly row: BotRow;
  readonly onNavigate: () => void;
  readonly children: ReactNode;
}) {
  const projectKey = useBotSettingsKey(props.row);
  return projectKey === null ? null : (
    <Link
      to="/projects/$projectKey"
      params={{ projectKey }}
      className={CARD_LINK_CLASS}
      onClick={props.onNavigate}
    >
      {props.children}
    </Link>
  );
}
