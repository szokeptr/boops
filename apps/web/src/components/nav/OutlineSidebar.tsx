import {
  type BotRow,
  type BotThreadRow,
  botAttention,
} from "@t3tools/client-runtime/state/bot-list";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { SidebarSectionId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  AppWindowIcon,
  ChevronRightIcon,
  EllipsisIcon,
  FolderIcon,
  FolderPlusIcon,
  HistoryIcon,
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  MessageCircleIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import { type MouseEvent, type ReactNode, use, useState } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useAllEnvironmentArtifacts } from "../../state/artifacts";
import { cn } from "../../lib/utils";
import { openCreateBotDialog } from "../CreateBotDialog";
import { ArchivedBotList } from "../bots/ArchivedBotList";
import { BotAvatar } from "../bots/BotAvatar";
import { botRowLabel, coatStyle } from "../bots/BotList";
import { BOT_ATTENTION_DOT, BotStatusLabel } from "../bots/BotStatusLabel";
import { botRowAvatarStatus } from "../bots/BotStatusLine";
import {
  sidebarEntryDndClassName,
  useSidebarEntryDnd,
  useSidebarItemDragActive,
} from "../bots/sidebarDnd";
import { createSidebarSection, SidebarSectionsContext } from "../bots/sidebarSectionsContext";
import {
  type SidebarEntry,
  SidebarDnd,
  SidebarSectionBlock,
  UnsortedHeader,
} from "../bots/SidebarSections";
import { botKey, useBotRoster } from "../bots/useBotRoster";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel } from "../ui/collapsible";
import { MenuItem } from "../ui/menu";
import { SidebarContent, SidebarFooter, SidebarGroup, useSidebar } from "../ui/sidebar";
import {
  NavNotices,
  navRowClassName,
  NavSearchField,
  NavSettingsMenu,
  NavStatus,
} from "./NavControls";
import { OffscreenWaiting } from "./OffscreenWaiting";
import {
  type NavPlace,
  useBotPlaces,
  useDraftBotKey,
  useNavPlace,
  useWaitingBots,
} from "./navPlace";

/** A few bots get room to breathe and say something; a crowd still fits without scrolling. */
type Density = "roomy" | "regular" | "compact";

const densityFor = (count: number): Density =>
  count <= 5 ? "roomy" : count <= 11 ? "regular" : "compact";

const AVATAR_SIZE: Record<Density, number> = { roomy: 42, regular: 34, compact: 28 };
/** Leaves start where the bot's name does. */
const LEAF_INDENT: Record<Density, string> = {
  roomy: "ps-14",
  regular: "ps-12",
  compact: "ps-10.5",
};
const FOLDED_ARTIFACTS = 3;

/** A: one list for everything. The bot you are with unfolds in it to show what it has. */
export function OutlineSidebar() {
  const { isMobile, setOpenMobile } = useSidebar();
  const onNavigate = isMobile ? () => setOpenMobile(false) : undefined;
  const roster = useBotRoster(onNavigate, { navigation: true });
  const place = useNavPlace();
  const waiting = useWaitingBots();
  const density = densityFor(roster.botRows.length);
  // What the user unfolded by hand stays that way; a fold only lasts while the bot is open.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useState<string | null>(null);
  // Branches opened since the pointer came in stay open until it leaves, so no row moves under it.
  const [lingering, setLingering] = useState<ReadonlySet<string> | null>(null);
  const activeKey = place.botKey;
  if (lingering !== null && activeKey !== null && !lingering.has(activeKey)) {
    setLingering(new Set(lingering).add(activeKey));
  }
  if (folded !== null && folded !== activeKey) setFolded(null);
  const isUnfolded = (key: string) =>
    key !== folded && (key === activeKey || unfolded.has(key) || lingering?.has(key) === true);
  const unfold = (key: string, open: boolean) => {
    const next = new Set(unfolded);
    if (open) next.add(key);
    else next.delete(key);
    setUnfolded(next);
    setFolded(!open && key === activeKey ? key : null);
    if (!open && lingering?.has(key)) {
      setLingering(new Set([...lingering].filter((other) => other !== key || key === activeKey)));
    }
  };
  const { sectionsApi, organized } = roster;
  // An empty section only takes up space, so it waits until it is asked for, made or dragged to.
  const [showEmpty, setShowEmpty] = useState(false);
  const [madeId, setMadeId] = useState<SidebarSectionId | null>(null);
  const { editingSectionId } = sectionsApi;
  if (editingSectionId !== null && editingSectionId !== madeId) setMadeId(editingSectionId);
  const filled = organized.sections.filter((entry) => entry.items.length > 0);
  const empty = organized.sections.filter((entry) => entry.items.length === 0);
  const branch = (row: BotRow, sectionId: SidebarSectionId | null) => (
    <OutlineBot
      key={row.key}
      row={row}
      sectionId={sectionId}
      density={density}
      place={place}
      waiting={waiting.get(row.key) ?? 0}
      jumpLabel={roster.jumpLabelByKey.get(row.key) ?? null}
      unfolded={isUnfolded(row.key)}
      onUnfold={(open) => unfold(row.key, open)}
      onNavigate={onNavigate}
      onOpen={() => {
        onNavigate?.();
        void roster.openBot(row);
      }}
      onContextMenu={(event) => void roster.showContextMenu(row, event)}
    />
  );
  const section = (entry: (typeof organized.sections)[number]) => (
    <SidebarSectionBlock
      key={entry.section.id}
      entry={entry}
      index={organized.sections.indexOf(entry)}
      headerVariant="plain"
      renderItem={(item: SidebarEntry, sectionId) => branch(item.row, sectionId)}
    />
  );
  return (
    <SidebarSectionsContext value={sectionsApi}>
      <div className="drag-region h-[var(--workspace-topbar-height)] shrink-0" />
      <div className="shrink-0 px-3 pb-2">
        <NavSearchField />
      </div>
      <SidebarContent
        className="min-h-full"
        // Home and what waits there stay put while the bots scroll.
        fixedHeader={
          <div className="pb-1.5">
            <SidebarGroup role="presentation">
              <OutlineDestinations
                place={place}
                density={density}
                waiting={waiting.size}
                onNavigate={onNavigate}
              />
            </SidebarGroup>
          </div>
        }
      >
        <SidebarGroup className="flex-1" role="presentation">
          <SidebarDnd sections={organized.sections}>
            <div
              className="mt-1 flex flex-col"
              onPointerEnter={() => setLingering(new Set(activeKey === null ? [] : [activeKey]))}
              onPointerLeave={() => setLingering(null)}
            >
              {roster.botRows.length === 0 ? (
                <EmptyOutline />
              ) : roster.pinned.length > 0 ? (
                <ul aria-label="Pinned bots" className="flex flex-col gap-px">
                  {roster.pinned.map((row) => branch(row, null))}
                </ul>
              ) : null}
              {filled.map(section)}
              {roster.unsorted.length > 0 ? (
                <>
                  {filled.length > 0 || roster.pinned.length > 0 ? (
                    <UnsortedHeader
                      label={filled.length > 0 ? "Everyone else" : "Bots"}
                      variant="plain"
                    />
                  ) : null}
                  <ul aria-label="Bots" className="flex flex-col gap-px">
                    {roster.unsorted.map((row) => branch(row, null))}
                  </ul>
                </>
              ) : null}
              {empty.filter((entry) => entry.section.id === madeId).map(section)}
              <EmptySections shown={showEmpty}>
                {empty.filter((entry) => entry.section.id !== madeId).map(section)}
              </EmptySections>
            </div>
          </SidebarDnd>
          <div className="mt-auto pt-2">
            <ArchivedBotList />
          </div>
        </SidebarGroup>
      </SidebarContent>
      <OffscreenWaiting />
      <OutlineFooter
        sectionsReady={roster.sectionsLoaded}
        emptySections={empty.length === 0 ? null : showEmpty ? "shown" : "hidden"}
        onToggleEmptySections={() => setShowEmpty(!showEmpty)}
      />
    </SidebarSectionsContext>
  );
}

function EmptySections(props: { readonly shown: boolean; readonly children: ReactNode }) {
  const dragging = useSidebarItemDragActive();
  return props.shown || dragging ? props.children : null;
}

function OutlineFooter(props: {
  readonly sectionsReady: boolean;
  readonly emptySections: "shown" | "hidden" | null;
  readonly onToggleEmptySections: () => void;
}) {
  const sections = use(SidebarSectionsContext);
  return (
    <SidebarFooter>
      <NavNotices />
      <div className="flex min-w-0 items-center gap-1">
        <Button variant="ghost-muted" size="sm" onClick={openCreateBotDialog}>
          <PlusIcon />
          New bot
        </Button>
        <NavStatus />
        <NavSettingsMenu>
          {props.sectionsReady && sections !== null ? (
            <MenuItem onClick={() => createSidebarSection(sections)}>
              <FolderPlusIcon />
              New section
            </MenuItem>
          ) : null}
          {props.emptySections !== null ? (
            <MenuItem onClick={props.onToggleEmptySections}>
              <FolderIcon />
              {props.emptySections === "shown" ? "Hide" : "Show"} empty sections
            </MenuItem>
          ) : null}
        </NavSettingsMenu>
      </div>
    </SidebarFooter>
  );
}

function EmptyOutline() {
  return (
    <div className="flex flex-col items-start gap-2 px-2 py-3 text-sm">
      <p className="text-pretty text-sidebar-muted-foreground">
        Your bots will stand here once you have one.
      </p>
      <Button size="sm" variant="outline" onClick={openCreateBotDialog}>
        <PlusIcon />
        New bot
      </Button>
    </div>
  );
}

function OutlineDestinations(props: {
  readonly place: NavPlace;
  readonly density: Density;
  readonly waiting: number;
  readonly onNavigate: (() => void) | undefined;
}) {
  const environments = useAllEnvironmentArtifacts();
  return (
    <ul aria-label="Boops" className="flex list-none flex-col gap-px">
      <OutlineDestination
        to="/"
        icon={HouseIcon}
        label="Home"
        description={props.waiting > 0 ? `Home, ${props.waiting} waiting for you` : "Home"}
        active={props.place.page === "home"}
        density={props.density}
        onNavigate={props.onNavigate}
      >
        {props.waiting > 0 ? (
          <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-warning px-1.25 font-semibold text-2xs text-black tabular-nums">
            {props.waiting}
          </span>
        ) : null}
      </OutlineDestination>
      {environments.some((environment) => environment.allowed) ? (
        <OutlineDestination
          to="/artifacts"
          icon={LayoutGridIcon}
          label="Artifacts"
          description="Artifacts"
          active={props.place.page === "artifacts"}
          density={props.density}
          onNavigate={props.onNavigate}
        />
      ) : null}
    </ul>
  );
}

function OutlineDestination(props: {
  readonly to: "/" | "/artifacts";
  readonly icon: LucideIcon;
  readonly label: string;
  readonly description: string;
  readonly active: boolean;
  readonly density: Density;
  readonly onNavigate: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const Icon = props.icon;
  return (
    <li>
      <Link
        to={props.to}
        aria-label={props.description}
        aria-current={props.active ? "page" : undefined}
        data-active={props.active}
        className={cn(
          navRowClassName,
          "h-8.5 gap-2.5 rounded-lg px-2 font-medium text-sidebar-foreground text-sm data-[active=true]:bg-sidebar-row-active",
        )}
        onClick={props.onNavigate}
      >
        <span
          className="flex shrink-0 justify-center"
          style={{ width: AVATAR_SIZE[props.density] }}
        >
          <Icon aria-hidden className="size-4.5 text-sidebar-foreground/75" />
        </span>
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        {props.children}
      </Link>
    </li>
  );
}

interface OutlineBotProps {
  readonly row: BotRow;
  readonly sectionId: SidebarSectionId | null;
  readonly density: Density;
  readonly place: NavPlace;
  readonly waiting: number;
  readonly jumpLabel: string | null;
  readonly unfolded: boolean;
  readonly onUnfold: (open: boolean) => void;
  readonly onNavigate: (() => void) | undefined;
  readonly onOpen: () => void;
  readonly onContextMenu: (event: MouseEvent) => void;
}

function OutlineBot(props: OutlineBotProps) {
  const { row, density, place } = props;
  const active = place.botKey === row.key;
  const places = useBotPlaces(row, active ? place.threadId : null);
  const newConversation = useNewThreadHandler();
  const drafting = useDraftBotKey() === row.key;
  const dnd = useSidebarEntryDnd(
    { kind: "item", key: botKey(row), label: row.name },
    props.sectionId,
  );
  const [allArtifacts, setAllArtifacts] = useState(false);
  const hasBranch =
    drafting || places.side.length + places.artifacts.length + places.activity.length > 0;
  const open = hasBranch && props.unfolded;
  const onMain = place.page === "conversation" && place.threadId === row.mainThreadId;
  const inActivity =
    place.page === "activity" ||
    (place.page === "conversation" &&
      !onMain &&
      !places.side.some((tab) => tab.threadId === place.threadId));
  // The row stands for the main conversation, and for whatever has no row of its own.
  const selected = active && (onMain || place.page === "settings" || !open);
  const openArtifact = places.artifacts.findIndex((artifact) => artifact.id === place.artifactId);
  const shownArtifacts =
    allArtifacts || places.artifacts.length <= FOLDED_ARTIFACTS + 1
      ? places.artifacts
      : places.artifacts.slice(0, Math.max(FOLDED_ARTIFACTS, openArtifact + 1));
  const child = { density, onNavigate: props.onNavigate };
  return (
    <li
      ref={(node) => {
        dnd.setNodeRef(node);
        if (active) node?.scrollIntoView({ block: "nearest" });
      }}
      style={coatStyle(row)}
      data-bot-greets=""
      data-waits={props.waiting > 0 ? "" : undefined}
      className={cn(
        "list-none rounded-xl transition-colors",
        active && open && "bg-(--bot-coat)/9 dark:bg-(--bot-coat)/8",
        sidebarEntryDndClassName(dnd),
      )}
    >
      <div {...dnd.listeners} className="group/bot relative">
        <OutlineBotTarget {...props} selected={selected}>
          <BotAvatar
            avatar={row.avatar}
            name={row.name}
            size={AVATAR_SIZE[density]}
            {...botRowAvatarStatus(row)}
          />
          <span
            className={cn(
              "flex min-w-0 flex-1 flex-col",
              // Room for the buttons that come up with the pointer.
              "group-focus-within/bot:pe-12 group-hover/bot:pe-12",
            )}
          >
            <span
              className={cn(
                "truncate text-sidebar-foreground text-sm",
                row.unread || props.waiting > 0 ? "font-semibold" : "font-medium",
              )}
            >
              {row.name}
            </span>
            {density === "roomy" ? (
              <span className="truncate text-xs text-sidebar-foreground/65">
                {row.lastMessagePreview === null
                  ? "Say hello"
                  : row.lastMessageFromUser
                    ? `You: ${row.lastMessagePreview}`
                    : row.lastMessagePreview}
              </span>
            ) : null}
          </span>
          <BotMark
            // Unfolded, each conversation below carries its own mark.
            row={open ? { ...row, unread: places.main?.unread === true } : row}
            waiting={props.waiting}
            jumpLabel={props.jumpLabel}
            // What the pointer can do takes the mark's place.
            className="group-focus-within/bot:hidden group-hover/bot:hidden"
          />
        </OutlineBotTarget>
        <span className="absolute inset-y-0 end-1 flex items-center gap-px opacity-0 group-focus-within/bot:opacity-100 group-hover/bot:opacity-100">
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={`New conversation with ${row.name}`}
            onClick={() => {
              props.onNavigate?.();
              void newConversation(scopeProjectRef(row.environmentId, row.projectId));
            }}
          >
            <SquarePenIcon />
          </Button>
          {hasBranch ? (
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-expanded={open}
              aria-label={open ? `Fold ${row.name}` : `Unfold ${row.name}`}
              onClick={() => props.onUnfold(!open)}
            >
              <ChevronRightIcon className={cn("transition-[rotate]", open && "rotate-90")} />
            </Button>
          ) : null}
        </span>
      </div>
      <Collapsible open={open}>
        <CollapsiblePanel>
          <ul aria-label={`${row.name}’s places`} className="flex flex-col gap-px pt-px pb-1.5">
            {places.side.map((tab) => (
              <OutlineLeaf
                key={tab.threadId}
                {...child}
                icon={MessageCircleIcon}
                label={tab.title}
                attention={tab}
                selected={active && place.threadId === tab.threadId}
                render={(shared) => (
                  <Link
                    to="/$environmentId/$threadId"
                    params={{ environmentId: tab.environmentId, threadId: tab.threadId }}
                    {...shared}
                  />
                )}
              />
            ))}
            {drafting ? (
              <OutlineLeaf {...child} icon={SquarePenIcon} label="New conversation" selected />
            ) : null}
            {shownArtifacts.map((artifact) => (
              <OutlineLeaf
                key={artifact.id}
                {...child}
                icon={AppWindowIcon}
                label={artifact.title}
                selected={place.artifactId === artifact.id}
                render={(shared) => (
                  <Link
                    to="/artifacts/$environmentId/$artifactId"
                    params={{ environmentId: row.environmentId, artifactId: artifact.id }}
                    {...shared}
                  />
                )}
              />
            ))}
            {shownArtifacts.length < places.artifacts.length ? (
              <OutlineLeaf
                {...child}
                icon={EllipsisIcon}
                label={`${places.artifacts.length - shownArtifacts.length} more artifacts`}
                onClick={() => setAllArtifacts(true)}
              />
            ) : null}
            {places.activity.length > 0 ? (
              <OutlineLeaf
                {...child}
                icon={HistoryIcon}
                label="Activity"
                count={places.activity.length}
                selected={active && inActivity}
                render={(shared) => (
                  <Link
                    to="/bots/$environmentId/$projectId/activity"
                    params={{ environmentId: row.environmentId, projectId: row.projectId }}
                    {...shared}
                  />
                )}
              />
            ) : null}
          </ul>
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

function OutlineBotTarget(
  props: OutlineBotProps & { readonly selected: boolean; readonly children: ReactNode },
) {
  const { row, density } = props;
  const className = cn(
    navRowClassName,
    "gap-2.5 rounded-xl px-2",
    density === "roomy" ? "py-2" : density === "regular" ? "h-10" : "h-8",
    "data-[active=true]:bg-(--bot-coat)/26 data-[active=true]:hover:bg-(--bot-coat)/26 dark:data-[active=true]:bg-(--bot-coat)/22 dark:data-[active=true]:hover:bg-(--bot-coat)/22",
  );
  const shared = {
    className,
    "aria-label": botRowLabel(row),
    "data-active": props.selected,
    onContextMenu: props.onContextMenu,
  };
  return row.mainThreadId === null ? (
    <button type="button" {...shared} onClick={props.onOpen}>
      {props.children}
    </button>
  ) : (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: row.environmentId, threadId: row.mainThreadId }}
      aria-current={props.selected ? "page" : undefined}
      {...shared}
      onClick={props.onNavigate}
    >
      {props.children}
    </Link>
  );
}

/** Needs you, unread, at work, or when it last spoke today. Older than that says nothing. */
function BotMark(props: {
  readonly row: BotRow;
  /** How many questions it has for the user. */
  readonly waiting: number;
  readonly jumpLabel: string | null;
  readonly className?: string;
}) {
  const { row } = props;
  const attention = props.waiting > 0 ? "needs-you" : botAttention(row);
  const className = cn(
    "shrink-0 text-2xs text-sidebar-muted-foreground tabular-nums",
    props.className,
  );
  if (props.jumpLabel !== null) return <span className={className}>{props.jumpLabel}</span>;
  // A question is a count, as on Home; a new message only a dot.
  if (attention === "needs-you") {
    return (
      <span
        aria-hidden
        className={cn(
          "flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-warning px-1.25 font-semibold text-2xs text-black tabular-nums",
          props.className,
        )}
      >
        {Math.max(1, props.waiting)}
      </span>
    );
  }
  if (attention === "unread") {
    return (
      <span
        aria-hidden
        className={cn("me-1.5 size-1.5 shrink-0 rounded-full bg-primary", props.className)}
      />
    );
  }
  if (row.status === "working") {
    return <BotStatusLabel status="working" className={cn("text-2xs", props.className)} />;
  }
  return row.status === "dozing" || row.mainThreadId === null ? null : (
    <span className={className}>
      <RelativeTime compact timestamp={row.lastActivityAt} />
    </span>
  );
}

interface LeafShared {
  readonly className: string;
  readonly children: ReactNode;
  readonly "aria-current": "page" | undefined;
  readonly "data-active": boolean;
  readonly onClick: (() => void) | undefined;
}

/** Something the bot has, set under its name. */
function OutlineLeaf(props: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly density: Density;
  readonly count?: number;
  readonly attention?: Pick<BotThreadRow, "status" | "unread">;
  readonly selected?: boolean;
  readonly render?: (shared: LeafShared) => ReactNode;
  readonly onClick?: () => void;
  readonly onNavigate: (() => void) | undefined;
}) {
  const Icon = props.icon;
  const attention = props.attention ? botAttention(props.attention) : null;
  const selected = props.selected === true;
  const shared: LeafShared = {
    className: cn(
      navRowClassName,
      "h-7.5 gap-2 rounded-lg pe-2.5 text-sidebar-foreground/75 text-sm hover:text-sidebar-foreground",
      LEAF_INDENT[props.density],
      "data-[active=true]:bg-(--bot-coat)/26 data-[active=true]:text-sidebar-foreground data-[active=true]:hover:bg-(--bot-coat)/26 dark:data-[active=true]:bg-(--bot-coat)/22 dark:data-[active=true]:hover:bg-(--bot-coat)/22",
      attention !== null && "font-medium text-sidebar-foreground",
    ),
    "aria-current": selected ? "page" : undefined,
    "data-active": selected,
    onClick: props.onClick ?? props.onNavigate,
    children: (
      <>
        <Icon aria-hidden className="size-3.5 shrink-0 opacity-65" />
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        {props.count === undefined ? null : (
          <span className="shrink-0 text-2xs text-sidebar-muted-foreground tabular-nums">
            {props.count}
          </span>
        )}
        {attention === null ? null : (
          <span
            role="img"
            aria-label={BOT_ATTENTION_DOT[attention].label}
            className={cn("size-1.5 shrink-0 rounded-full", BOT_ATTENTION_DOT[attention].className)}
          />
        )}
      </>
    ),
  };
  return (
    <li className="list-none px-1">
      {props.render ? props.render(shared) : <button type="button" {...shared} />}
    </li>
  );
}
