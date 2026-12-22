import {
  type BotRow,
  type BotThreadRow,
  botAttention,
} from "@t3tools/client-runtime/state/bot-list";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentMachineKind, SidebarSectionId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  AppWindowIcon,
  ChevronRightIcon,
  EllipsisIcon,
  HistoryIcon,
  type LucideIcon,
  MessageCircleIcon,
  SquarePenIcon,
} from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { cn } from "../../lib/utils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel } from "../ui/collapsible";
import { BotAvatar } from "./BotAvatar";
import { foldedConversations } from "./botPlaces.logic";
import { type OpenPlace, useBotPlaces, useDraftBotKey } from "./botPlaces";
import { botRowLabel, coatStyle } from "./botRowPresentation";
import { BOT_ATTENTION_DOT, BotStatusLabel, WaitingCount } from "./BotStatusLabel";
import { botRowAvatarStatus } from "./BotStatusLine";
import { sidebarEntryDndClassName, useSidebarEntryDnd } from "./sidebarDnd";
import { botKey } from "./useBotRoster";
import type { useBotHoverCard } from "./useBotHoverCard";
import type { useSidebarBranches } from "./useSidebarBranches";

/** A few bots get room to breathe and say something; a crowd still fits without scrolling. */
export type SidebarDensity = "roomy" | "regular" | "compact";

export const sidebarDensityFor = (bots: number): SidebarDensity =>
  bots <= 5 ? "roomy" : bots <= 11 ? "regular" : "compact";

/**
 * A face's square is a fifth air, so it may stand taller than its row. Every density keeps names on
 * one edge with the icons of Home and Artifacts above them.
 */
export const SIDEBAR_FACE_SIZE: Record<SidebarDensity, number> = {
  roomy: 48,
  regular: 42,
  compact: 38,
};

const ROW_HEIGHT: Record<SidebarDensity, string> = {
  roomy: "h-13.5",
  regular: "h-10",
  compact: "h-8.25",
};

/** Leaves start where the bot's name does. */
const LEAF_INDENT: Record<SidebarDensity, string> = {
  roomy: "ps-13.5",
  regular: "ps-12",
  compact: "ps-11",
};

const FOLDED_ARTIFACTS = 2;

const SELECTED_CLASS =
  "data-[active=true]:bg-(--bot-coat)/26 data-[active=true]:hover:bg-(--bot-coat)/26 dark:data-[active=true]:bg-(--bot-coat)/22 dark:data-[active=true]:hover:bg-(--bot-coat)/22";

export const SIDEBAR_ROW_CLASS =
  "flex w-full min-w-0 cursor-pointer items-center text-start outline-hidden transition-colors duration-100 hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export interface BotSidebarRowProps {
  readonly row: BotRow;
  readonly sectionId: SidebarSectionId | null;
  /** Pins stay in the order they were pinned. */
  readonly pinned: boolean;
  readonly density: SidebarDensity;
  readonly place: OpenPlace;
  /** How many questions it has for the user. */
  readonly waiting: number;
  readonly jumpLabel: string | null;
  /** The machine it is on, where bots run on more than this one. */
  readonly machine: { readonly kind: EnvironmentMachineKind; readonly label: string } | null;
  readonly branches: ReturnType<typeof useSidebarBranches>;
  readonly card: ReturnType<typeof useBotHoverCard>;
  readonly onNavigate: (() => void) | undefined;
  readonly onOpen: () => void;
  /** Its right-click menu is up. */
  readonly menuOpen: boolean;
  readonly onContextMenu: (event: MouseEvent) => void;
}

/** A bot, and under it, while it stands open, what it has. */
export function BotSidebarRow(props: BotSidebarRowProps) {
  const { row, density, place, branches, card } = props;
  const active = place.botKey === row.key;
  const places = useBotPlaces(row, active ? place.threadId : null);
  const newConversation = useNewThreadHandler();
  const drafting = useDraftBotKey() === row.key;
  const dnd = useSidebarEntryDnd(
    { kind: "item", key: botKey(row), label: row.name },
    props.sectionId,
    props.pinned,
  );
  const hasBranch =
    drafting || places.side.length + places.artifacts.length + places.activity.length > 0;
  const open = hasBranch && branches.isOpen(row.key);
  const onMain = place.page === "conversation" && place.threadId === row.mainThreadId;
  // The row stands for the main conversation, and for whatever has no row of its own.
  const selected = active && (onMain || place.page === "settings" || !open);
  // A closed bot shows what it has in a card; an open one lists it right here.
  const peeks = !active && !open;
  const peeking = card.open && card.card?.key === row.key;
  const branchProps = branches.rowProps(row.key);
  const cardProps = card.rowProps(row.key);
  const start = () => {
    card.close();
    props.onNavigate?.();
    void newConversation(scopeProjectRef(row.environmentId, row.projectId));
  };
  const toggle = () => {
    card.close();
    branches.toggle(row.key, !open);
  };
  return (
    <li
      ref={(node) => {
        dnd.setNodeRef(node);
        if (active) branches.openRowRef(node);
      }}
      style={coatStyle(row)}
      onTransitionEnd={(event) => {
        if (event.propertyName === "height") branches.branchMoved();
      }}
      data-bot-greets=""
      data-waits={props.waiting > 0 ? 1 : undefined}
      data-dragging={dnd.isDragging || undefined}
      className={cn(
        // Clear of the fade at the ends of the list when it scrolls into sight.
        "scroll-my-6 list-none rounded-xl transition-colors",
        active && open && "bg-(--bot-coat)/9 dark:bg-(--bot-coat)/8",
        sidebarEntryDndClassName(dnd),
      )}
    >
      <div
        {...dnd.listeners}
        data-popup-open={peeking || props.menuOpen ? "" : undefined}
        className="group/bot relative"
        onPointerDown={card.close}
        onClickCapture={(event) => {
          card.close();
          branchProps.onClickCapture(event);
        }}
        onPointerEnter={(event) => {
          branchProps.onPointerEnter();
          if (peeks) cardProps.onPointerEnter(event);
        }}
        onPointerLeave={() => {
          branchProps.onPointerLeave();
          cardProps.onPointerLeave();
        }}
        onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
          if (event.key !== "ArrowRight" || !peeks) return;
          event.preventDefault();
          card.openFromKeyboard(row.key, event.currentTarget);
        }}
      >
        <BotTarget
          {...props}
          selected={selected}
          peeks={peeks}
          pointedAt={peeking || props.menuOpen}
        >
          <span className="-my-2 flex shrink-0">
            <BotAvatar
              avatar={row.avatar}
              name={row.name}
              size={SIDEBAR_FACE_SIZE[density]}
              {...botRowAvatarStatus(row)}
            />
          </span>
          <span
            className={cn(
              "flex min-w-0 flex-1 flex-col",
              // Room for the buttons that come up with the pointer.
              "group-has-focus-visible/bot:pe-12 group-hover/bot:pe-12",
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  "truncate text-sidebar-foreground text-sm",
                  row.unread || props.waiting > 0 ? "font-semibold" : "font-medium",
                )}
              >
                {row.name}
              </span>
              {props.machine === null ? null : (
                <span
                  role="img"
                  aria-label={`On ${props.machine.label}`}
                  className="shrink-0 text-sidebar-muted-foreground/70"
                >
                  <EnvironmentMachineIcon
                    aria-hidden
                    kind={props.machine.kind}
                    className="size-3"
                  />
                </span>
              )}
            </span>
            {density === "roomy" ? (
              <span className="truncate text-sidebar-foreground/65 text-xs">
                {row.lastMessagePreview === null
                  ? "Say hello"
                  : row.lastMessageFromUser
                    ? `You: ${row.lastMessagePreview}`
                    : row.lastMessagePreview}
              </span>
            ) : null}
          </span>
          <BotMark
            // Open, each conversation below carries its own mark.
            row={open ? { ...row, unread: places.main?.unread === true } : row}
            waiting={props.waiting}
            jumpLabel={props.jumpLabel}
          />
        </BotTarget>
        <span className="pointer-events-none absolute inset-y-0 end-1 flex items-center gap-px opacity-0 group-has-focus-visible/bot:pointer-events-auto group-has-focus-visible/bot:opacity-100 group-hover/bot:pointer-events-auto group-hover/bot:opacity-100">
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={`New conversation with ${row.name}`}
            onClick={start}
          >
            <SquarePenIcon />
          </Button>
          {hasBranch ? (
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-expanded={open}
              aria-label={open ? `Fold ${row.name}` : `Unfold ${row.name}`}
              onClick={toggle}
            >
              <ChevronRightIcon className={cn("transition-[rotate]", open && "rotate-90")} />
            </Button>
          ) : null}
        </span>
      </div>
      <Collapsible open={open}>
        <CollapsiblePanel>
          <BotBranch
            row={row}
            density={density}
            place={place}
            active={active}
            drafting={drafting}
            onNavigate={props.onNavigate}
            places={places}
          />
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

function BotTarget(
  props: BotSidebarRowProps & {
    readonly selected: boolean;
    readonly peeks: boolean;
    /** By its card or its menu, wherever the pointer is. */
    readonly pointedAt: boolean;
    readonly children: ReactNode;
  },
) {
  const { row } = props;
  const shared = {
    className: cn(
      SIDEBAR_ROW_CLASS,
      "gap-1.5 rounded-xl pe-2 ps-1",
      ROW_HEIGHT[props.density],
      SELECTED_CLASS,
      props.pointedAt && "bg-sidebar-row-hover",
    ),
    "aria-label": botRowLabel(row, props.waiting),
    "aria-keyshortcuts": props.peeks ? "ArrowRight" : undefined,
    "data-active": props.selected,
    "data-sidebar-row": "",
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
  readonly waiting: number;
  readonly jumpLabel: string | null;
}) {
  const { row } = props;
  const attention = props.waiting > 0 ? "needs-you" : botAttention(row);
  // What the pointer can do takes the mark's place.
  const className =
    "shrink-0 text-2xs text-sidebar-muted-foreground tabular-nums group-has-focus-visible/bot:hidden group-hover/bot:hidden";
  if (props.jumpLabel !== null) return <span className={className}>{props.jumpLabel}</span>;
  // A question is a count, as on Home; a new message only a dot.
  if (attention === "needs-you") {
    return (
      <WaitingCount
        count={Math.max(1, props.waiting)}
        className="group-has-focus-visible/bot:hidden group-hover/bot:hidden"
      />
    );
  }
  if (attention === "unread") {
    return (
      <span aria-hidden className={cn(className, "me-1.5 size-1.5 rounded-full bg-primary")} />
    );
  }
  if (row.status === "working") {
    return (
      <span className={className}>
        <BotStatusLabel plain status="working" />
      </span>
    );
  }
  return row.status === "dozing" || row.mainThreadId === null ? null : (
    <span className={className}>
      <RelativeTime compact timestamp={row.lastActivityAt} />
    </span>
  );
}

function BotBranch(props: {
  readonly row: BotRow;
  readonly density: SidebarDensity;
  readonly place: OpenPlace;
  readonly active: boolean;
  readonly drafting: boolean;
  readonly places: ReturnType<typeof useBotPlaces>;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { row, place, places, active } = props;
  const [all, setAll] = useState(false);
  const side = all ? places.side : foldedConversations(places.side, active ? place.threadId : null);
  const openArtifact = places.artifacts.findIndex((artifact) => artifact.id === place.artifactId);
  const artifacts =
    all || places.artifacts.length <= FOLDED_ARTIFACTS + 1
      ? places.artifacts
      : places.artifacts.filter(
          (_, index) =>
            index === openArtifact ||
            index < FOLDED_ARTIFACTS - (openArtifact >= FOLDED_ARTIFACTS ? 1 : 0),
        );
  const folded = places.side.length - side.length + places.artifacts.length - artifacts.length;
  const inActivity =
    place.page === "activity" ||
    (place.page === "conversation" &&
      place.threadId !== row.mainThreadId &&
      !places.side.some((tab) => tab.threadId === place.threadId));
  const leaf = { density: props.density, onNavigate: props.onNavigate };
  return (
    <ul aria-label={`${row.name}’s places`} className="flex flex-col gap-px pt-px pb-1.5">
      {side.map((tab) => (
        <Leaf
          key={tab.threadId}
          {...leaf}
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
      {props.drafting ? (
        <Leaf {...leaf} icon={SquarePenIcon} label="New conversation" selected />
      ) : null}
      {artifacts.map((artifact) => (
        <Leaf
          key={artifact.id}
          {...leaf}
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
      {folded > 0 ? (
        <Leaf {...leaf} icon={EllipsisIcon} label={`${folded} more`} onClick={() => setAll(true)} />
      ) : null}
      {places.activity.length > 0 ? (
        <Leaf
          {...leaf}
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
  );
}

interface LeafShared {
  readonly className: string;
  readonly children: ReactNode;
  readonly "aria-current": "page" | undefined;
  readonly "data-active": boolean;
  readonly "data-sidebar-row": string;
  readonly onClick: (() => void) | undefined;
}

/** Something the bot has, set under its name. */
function Leaf(props: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly density: SidebarDensity;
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
      SIDEBAR_ROW_CLASS,
      "h-7.5 gap-2 rounded-lg pe-2.5 text-sidebar-foreground/75 text-sm hover:text-sidebar-foreground data-[active=true]:text-sidebar-foreground",
      LEAF_INDENT[props.density],
      SELECTED_CLASS,
      attention !== null && "font-medium text-sidebar-foreground",
    ),
    "aria-current": selected ? "page" : undefined,
    "data-active": selected,
    "data-sidebar-row": "",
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
