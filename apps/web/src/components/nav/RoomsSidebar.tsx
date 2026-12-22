import { botConnections } from "@t3tools/client-runtime/bot-details";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { type BotRow, botAttention } from "@t3tools/client-runtime/state/bot-list";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { Link } from "@tanstack/react-router";
import {
  ChevronRightIcon,
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  UsersRoundIcon,
} from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { useBotRows } from "../../hooks/useBotRows";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useClientSettings } from "../../hooks/useSettings";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { cn } from "../../lib/utils";
import { useAllEnvironmentArtifacts } from "../../state/artifacts";
import { useConnectorConnections } from "../../state/connectors";
import { useProject } from "../../state/entities";
import { ArtifactTile } from "../artifacts/ArtifactTile";
import { ArchivedBotList } from "../bots/ArchivedBotList";
import { BotAvatar } from "../bots/BotAvatar";
import { botRowLabel, coatStyle } from "../bots/BotList";
import { BotMenu } from "../bots/BotMenu";
import { BotListPanel } from "../bots/BotSidebar";
import { BOT_ATTENTION_DOT } from "../bots/BotStatusLabel";
import { botRowAvatarStatus, BotStatusLine } from "../bots/BotStatusLine";
import { useBotRoster } from "../bots/useBotRoster";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { ThreadAutomationsPanel } from "../chat/ThreadAutomationsPanel";
import { ThreadOpenItemsPanel } from "../chat/ThreadOpenItemsPanel";
import { openCreateBotDialog } from "../CreateBotDialog";
import { ScrollArea } from "../ui/scroll-area";
import { useSidebar, useSidebarVisibility } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useArtifactFilterStore } from "./artifactFilter";
import { Everyone } from "./Everyone";
import { setEveryoneOpen } from "./everyoneStore";
import { OffscreenWaiting } from "./OffscreenWaiting";
import { ActivityRow, BotConversations, ROOM_ROW_CLASS, SELECTED_COAT_CLASS } from "./BotPieces";
import {
  NavButton,
  NavFloatingNotices,
  NavSettingsMenu,
  NavUpdate,
  useShortcutLabel,
} from "./NavControls";
import {
  type BotPlaces,
  type NavPlace,
  useBotPlaces,
  useDraftBotKey,
  useNavPlace,
  useWaitingBots,
} from "./navPlace";

/** Below this a room would leave the conversation less than a readable column. */
const NARROW_QUERY = "(max-width: 979px)";

/** B: a rail of faces that never moves, and beside it the room of whoever is picked. */
export function RoomsSidebar() {
  const { isMobile, setOpen, setOpenMobile } = useSidebar();
  const onNavigate = isMobile ? () => setOpenMobile(false) : undefined;
  const narrow = useMediaQuery(NARROW_QUERY);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a resize past the breakpoint hides or returns the room; the toggle still overrides it
  useEffect(() => setOpen(!narrow), [narrow, setOpen]);
  const place = useNavPlace();
  const roster = useBotRoster(onNavigate, { navigation: true });
  const row = roster.botRows.find((bot) => bot.key === place.botKey) ?? null;
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <Rail roster={roster} place={place} onNavigate={onNavigate} />
      {/* As wide as the open sidebar leaves it, so hiding it slides it away without a reflow. */}
      <div className="flex w-[calc(var(--sidebar-width)-var(--nav-rail-width))] shrink-0 flex-col border-sidebar-border border-s bg-(--nav-room-surface) dark:[--card:color-mix(in_srgb,var(--nav-room-surface),var(--foreground)_4%)] group-data-[state=collapsed]:invisible">
        {row !== null ? (
          <BotRoom key={row.key} row={row} place={place} onNavigate={onNavigate} />
        ) : isMobile ? (
          <EveryoneRoom onNavigate={onNavigate} />
        ) : null}
      </div>
      <Everyone roster={roster} place={place} />
      <NavFloatingNotices />
    </div>
  );
}

const RAIL_ITEM_CLASS = cn(
  "group/rail relative flex w-17 cursor-pointer flex-col items-center rounded-xl pt-1 pb-1.5 outline-hidden transition-colors duration-100",
  "hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);

const RAIL_LABEL_CLASS =
  "line-clamp-2 w-full px-0.5 text-center text-2xs leading-tight wrap-break-word text-sidebar-muted-foreground group-hover/rail:text-sidebar-foreground group-data-[active=true]/rail:font-semibold group-data-[active=true]/rail:text-sidebar-foreground";

function Rail(props: {
  readonly roster: ReturnType<typeof useBotRoster>;
  readonly place: NavPlace;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { roster, place } = props;
  const waiting = useWaitingBots();
  const roomShown = useSidebarVisibility();
  const environments = useAllEnvironmentArtifacts();
  // Sections stand apart here without a name; folding one hides its bots elsewhere, never here.
  const groups = [
    { key: "pinned", label: "Pinned", rows: roster.pinned },
    ...roster.organized.sections.map((entry) => ({
      key: entry.section.id as string,
      label: entry.section.title,
      rows: entry.items.map((item) => item.row),
    })),
    { key: "rest", label: "Bots", rows: roster.unsorted },
  ].filter((group) => group.rows.length > 0);
  return (
    <div className="flex w-(--nav-rail-width) shrink-0 flex-col items-center bg-(--nav-surface)">
      <div className="drag-region h-[var(--workspace-topbar-height)] w-full shrink-0" />
      <ul aria-label="Boops" className="flex shrink-0 list-none flex-col items-center gap-0.5">
        <RailPlace
          to="/"
          icon={HouseIcon}
          label="Home"
          active={place.page === "home"}
          waiting={waiting.size}
          onNavigate={props.onNavigate}
        />
        {environments.some((environment) => environment.allowed) ? (
          <RailPlace
            to="/artifacts"
            icon={LayoutGridIcon}
            label="Artifacts"
            active={place.page === "artifacts"}
            waiting={0}
            onNavigate={props.onNavigate}
          />
        ) : null}
      </ul>
      <span aria-hidden className="my-2 h-px w-8 shrink-0 bg-sidebar-border" />
      <ScrollArea hideScrollbars scrollFade viewportTabIndex={-1} className="min-h-0 w-full flex-1">
        <div className="flex flex-col items-center pb-3">
          {groups.map((group, index) => (
            <ul
              key={group.key}
              aria-label={group.label}
              className={cn(
                "flex list-none flex-col items-center gap-0.5",
                index > 0 &&
                  "mt-2 before:mb-1.5 before:h-px before:w-8 before:bg-sidebar-border before:content-['']",
              )}
            >
              {group.rows.map((row) => (
                <RailBot
                  key={row.key}
                  row={row}
                  active={place.botKey === row.key}
                  roomShown={roomShown}
                  waiting={waiting.has(row.key)}
                  jumpLabel={roster.jumpLabelByKey.get(row.key) ?? null}
                  onNavigate={props.onNavigate}
                  onOpen={() => {
                    props.onNavigate?.();
                    void roster.openBot(row);
                  }}
                  onContextMenu={(event) => void roster.showContextMenu(row, event)}
                />
              ))}
            </ul>
          ))}
          <button
            type="button"
            aria-label="New bot"
            className={cn(RAIL_ITEM_CLASS, "mt-0.5")}
            onClick={openCreateBotDialog}
          >
            <span className="flex size-11 items-center justify-center">
              <span className="flex size-8 items-center justify-center rounded-full border border-sidebar-muted-foreground/40 border-dashed text-sidebar-muted-foreground group-hover/rail:border-sidebar-foreground/50 group-hover/rail:text-sidebar-foreground">
                <PlusIcon aria-hidden className="size-4" />
              </span>
            </span>
            <span className={RAIL_LABEL_CLASS}>New bot</span>
          </button>
        </div>
      </ScrollArea>
      <OffscreenWaiting />
      <span aria-hidden className="h-px w-8 shrink-0 bg-sidebar-border" />
      <div className="flex shrink-0 flex-col items-center gap-0.5 py-2">
        <NavUpdate />
        <SearchTool side="right" />
        <NavButton label="Everyone" side="right" onClick={() => setEveryoneOpen(true)}>
          <UsersRoundIcon />
        </NavButton>
        <NavSettingsMenu side="right" align="end" />
      </div>
    </div>
  );
}

function RailPlace(props: {
  readonly to: "/" | "/artifacts";
  readonly icon: LucideIcon;
  readonly label: string;
  readonly active: boolean;
  readonly waiting: number;
  readonly onNavigate: (() => void) | undefined;
}) {
  const Icon = props.icon;
  return (
    <li>
      <Link
        to={props.to}
        className={cn(RAIL_ITEM_CLASS, "data-[active=true]:bg-sidebar-row-active")}
        data-active={props.active}
        aria-current={props.active ? "page" : undefined}
        aria-label={props.waiting > 0 ? `${props.label}, ${props.waiting} waiting` : props.label}
        onClick={props.onNavigate}
      >
        <span className="relative flex h-8 items-center justify-center">
          <Icon
            aria-hidden
            className="size-5 text-sidebar-foreground/75 group-data-[active=true]/rail:text-sidebar-foreground"
          />
          {props.waiting > 0 ? (
            <span className="absolute -end-3.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-warning px-1 font-semibold text-2xs text-black tabular-nums ring-2 ring-(--nav-surface)">
              {props.waiting}
            </span>
          ) : null}
        </span>
        <span className={RAIL_LABEL_CLASS}>{props.label}</span>
      </Link>
    </li>
  );
}

const scrollIntoRail = (node: HTMLLIElement | null) => node?.scrollIntoView({ block: "nearest" });

function RailBot(props: {
  readonly row: BotRow;
  readonly active: boolean;
  readonly roomShown: boolean;
  readonly waiting: boolean;
  readonly jumpLabel: string | null;
  readonly onNavigate: (() => void) | undefined;
  readonly onOpen: () => void;
  readonly onContextMenu: (event: MouseEvent) => void;
}) {
  const { row } = props;
  // Its room says which conversation is new, or what it waits on.
  const attention =
    props.active && props.roomShown ? null : props.waiting ? "needs-you" : botAttention(row);
  const shared = {
    className: cn(
      RAIL_ITEM_CLASS,
      "data-[active=true]:bg-(--bot-coat)/26 data-[active=true]:hover:bg-(--bot-coat)/26 dark:data-[active=true]:bg-(--bot-coat)/22 dark:data-[active=true]:hover:bg-(--bot-coat)/22",
    ),
    style: coatStyle(row),
    "aria-label": botRowLabel(row),
    "data-active": props.active,
    onContextMenu: props.onContextMenu,
    children: (
      <>
        <span className="relative flex">
          <BotAvatar avatar={row.avatar} name={row.name} size={44} {...botRowAvatarStatus(row)} />
          {attention === null ? null : (
            <span
              aria-hidden
              className={cn(
                "absolute end-0.5 top-1 rounded-full",
                attention === "needs-you" ? "size-3" : "size-2",
                !props.active && "ring-2 ring-(--nav-surface)",
                BOT_ATTENTION_DOT[attention].className,
              )}
            />
          )}
        </span>
        <span className={RAIL_LABEL_CLASS}>{props.jumpLabel ?? row.name}</span>
      </>
    ),
  };
  return (
    <li
      data-bot-greets=""
      data-waits={props.waiting ? "" : undefined}
      ref={props.active ? scrollIntoRail : undefined}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            row.mainThreadId === null ? (
              <button type="button" {...shared} onClick={props.onOpen} />
            ) : (
              <Link
                to="/$environmentId/$threadId"
                params={{ environmentId: row.environmentId, threadId: row.mainThreadId }}
                aria-current={props.active ? "page" : undefined}
                {...shared}
                onClick={props.onNavigate}
              />
            )
          }
        />
        <TooltipPopup side="right">
          <span className="flex items-center gap-2">
            {row.name}
            <span className="text-muted-foreground">
              <BotStatusLine row={row} />
            </span>
          </span>
        </TooltipPopup>
      </Tooltip>
    </li>
  );
}

/** A room's first line, level with the window's buttons, then its name. */
function RoomFrame(props: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly tools?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center justify-end gap-0.5 px-2.5">
        <div className="flex items-center gap-0.5 [-webkit-app-region:no-drag]">{props.tools}</div>
      </div>
      <ScrollArea scrollFade viewportTabIndex={-1} className="min-h-0 flex-1">
        <header className="px-4 pb-2">
          <h2 className="truncate font-bold text-2xl tracking-tight">{props.title}</h2>
          {props.detail ? (
            <p className="truncate text-muted-foreground text-sm">{props.detail}</p>
          ) : null}
        </header>
        {props.children}
      </ScrollArea>
    </>
  );
}

function SearchTool(props: { readonly side?: "right" }) {
  return (
    <NavButton
      label="Search"
      shortcut={useShortcutLabel("commandPalette.toggle")}
      side={props.side}
      onClick={() => openCommandPalette()}
    >
      <SearchIcon />
    </NavButton>
  );
}

function EveryoneRoom(props: { readonly onNavigate: (() => void) | undefined }) {
  const bots = useBotRows();
  return (
    <RoomFrame title="Bots" tools={<SearchTool />}>
      <div className="flex flex-col px-2 pb-4">
        <BotListPanel quiet {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})} />
        {bots.length > 0 ? (
          <div className="pt-4">
            <ArchivedBotList />
          </div>
        ) : null}
      </div>
    </RoomFrame>
  );
}

const ROOM_ARTIFACTS = 4;
const ROOM_ACTIVITY = 3;

/** Everything one bot has, in the order you reach for it. */
function BotRoom(props: {
  readonly row: BotRow;
  readonly place: NavPlace;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { row, place } = props;
  const project = useProject({ environmentId: row.environmentId, projectId: row.projectId });
  const places = useBotPlaces(row, place.threadId);
  const drafting = useDraftBotKey() === row.key;
  const startConversation = useNewThreadHandler();
  const newConversation = () => {
    props.onNavigate?.();
    void startConversation(scopeProjectRef(row.environmentId, row.projectId));
  };
  const artifacts = places.artifacts.slice(0, ROOM_ARTIFACTS);
  const { setBotKey } = useArtifactFilterStore();
  return (
    <div style={coatStyle(row)} className="contents">
      <RoomFrame
        title={row.name}
        detail={<BotStatusLine row={row} />}
        tools={
          <>
            <NavButton label="New conversation" onClick={newConversation}>
              <SquarePenIcon />
            </NavButton>
            {project ? <BotMenu project={project} trigger="more" /> : null}
          </>
        }
      >
        <ul aria-label="Conversations" className="flex list-none flex-col gap-px px-2 pt-1">
          <BotConversations
            row={row}
            places={places}
            openThreadId={place.threadId}
            onNavigate={props.onNavigate}
          />
          {drafting || places.main === null ? (
            <li>
              <button
                type="button"
                data-active={drafting}
                className={cn(ROOM_ROW_CLASS, drafting && SELECTED_COAT_CLASS)}
                onClick={newConversation}
              >
                <span className="font-medium text-sm">New conversation</span>
                <span className="text-muted-foreground text-sm">
                  {drafting ? "Being written" : "Say hello"}
                </span>
              </button>
            </li>
          ) : null}
        </ul>
        <div className="flex flex-col pb-8 [&>section]:pt-7! [&>section]:pb-0!">
          {project ? <ThreadOpenItemsPanel project={project} /> : null}
          {artifacts.length > 0 ? (
            <RoomSection
              title="Artifacts"
              count={places.artifacts.length > artifacts.length ? places.artifacts.length : null}
              render={(shared) => (
                <Link to="/artifacts" {...shared} onClick={() => setBotKey(row.key)} />
              )}
            >
              <ul
                className={cn(
                  "grid list-none gap-x-3 gap-y-4 px-4",
                  artifacts.length > 1 && "grid-cols-2",
                )}
              >
                {artifacts.map((artifact) => (
                  <li key={artifact.id} className="min-w-0">
                    <ArtifactTile
                      environmentId={row.environmentId}
                      artifact={artifact}
                      wide={artifacts.length === 1}
                    />
                  </li>
                ))}
              </ul>
            </RoomSection>
          ) : null}
          {row.mainThreadId === null ? null : (
            <ThreadAutomationsPanel
              environmentId={row.environmentId}
              threadId={row.mainThreadId}
              projectId={row.projectId}
            />
          )}
          <RoomActivity row={row} places={places} place={place} onNavigate={props.onNavigate} />
          {project ? <RoomSources project={project} /> : null}
        </div>
      </RoomFrame>
    </div>
  );
}

interface SectionLinkProps {
  readonly className: string;
  readonly children: ReactNode;
}

/** A part of the room. Its name leads to all of it. */
function RoomSection(props: {
  readonly title: string;
  /** How many there are, when the room does not show them all. */
  readonly count: number | null;
  readonly render: (shared: SectionLinkProps) => ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-1.5 flex px-2">
        {props.render({
          className:
            "group/section flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-lg px-2 font-semibold text-sm outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:bg-(--bot-coat)/26 dark:aria-[current=page]:bg-(--bot-coat)/22",
          children: (
            <>
              {props.title}
              <ChevronRightIcon
                aria-hidden
                className="size-3.5 text-muted-foreground/70 transition-[translate] group-hover/section:translate-x-0.5"
              />
              {props.count === null ? null : (
                <span className="ms-auto font-normal text-2xs text-muted-foreground tabular-nums">
                  {props.count}
                </span>
              )}
            </>
          ),
        })}
      </h3>
      {props.children}
    </section>
  );
}

/** Where the bot reads from, in a line: what needs fixing is fixed in its settings. */
function RoomSources(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  // Bots without connections skip the query.
  const environmentId = (project.connectionIds?.length ?? 0) > 0 ? project.environmentId : null;
  const { connections } = useConnectorConnections(environmentId);
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const sources = botConnections(connections, project.connectionIds);
  if (sources.length === 0) return null;
  const broken = sources.filter((source) => source.status !== "connected").length;
  return (
    <RoomSection
      title="Connected sources"
      count={sources.length}
      render={(shared) => (
        <Link
          to="/projects/$projectKey"
          params={{ projectKey: deriveLogicalProjectKeyFromSettings(project, grouping) }}
          {...shared}
        />
      )}
    >
      {broken > 0 ? (
        <p className="px-4 text-muted-foreground text-sm">
          {broken} {broken === 1 ? "needs" : "need"} you to sign in
        </p>
      ) : null}
    </RoomSection>
  );
}

function RoomActivity(props: {
  readonly row: BotRow;
  readonly places: BotPlaces;
  readonly place: NavPlace;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { row, places, place } = props;
  if (places.activity.length === 0) return null;
  const shown = places.activity.slice(0, ROOM_ACTIVITY);
  return (
    <RoomSection
      title="Activity"
      count={places.activity.length > shown.length ? places.activity.length : null}
      render={(shared) => (
        <Link
          to="/bots/$environmentId/$projectId/activity"
          params={{ environmentId: row.environmentId, projectId: row.projectId }}
          aria-current={place.page === "activity" ? "page" : undefined}
          {...shared}
          onClick={props.onNavigate}
        />
      )}
    >
      <ul className="flex list-none flex-col gap-px px-2">
        {shown.map((run) => (
          <ActivityRow
            key={run.threadId}
            run={run}
            openThreadId={place.threadId}
            onNavigate={props.onNavigate}
          />
        ))}
      </ul>
    </RoomSection>
  );
}
