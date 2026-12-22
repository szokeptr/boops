import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { SidebarSectionId } from "@t3tools/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import {
  FolderIcon,
  FolderPlusIcon,
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  PlusIcon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { useAllEnvironmentArtifacts } from "../../state/artifacts";
import { useEnvironmentMachines, usePrimaryEnvironmentId } from "../../state/environments";
import { openCreateBotDialog } from "../CreateBotDialog";
import {
  SidebarMoreMenu,
  SidebarNotices,
  SidebarSearchField,
  SidebarStatus,
  SidebarTitleBar,
} from "../sidebar/SidebarChrome";
import { Button } from "../ui/button";
import { MenuItem } from "../ui/menu";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  useSidebar,
  useSidebarVisibility,
} from "../ui/sidebar";
import { ArchivedBotList } from "./ArchivedBotList";
import { BotHoverCard } from "./BotHoverCard";
import { type OpenPlace, useOpenPlace, useWaitingBots } from "./botPlaces";
import {
  BotSidebarRow,
  SIDEBAR_FACE_SIZE,
  SIDEBAR_ROW_CLASS,
  type SidebarDensity,
  sidebarDensityFor,
} from "./BotSidebarRow";
import { WaitingCount } from "./BotStatusLabel";
import { OffscreenWaiting } from "./OffscreenWaiting";
import { useSidebarItemDragActive } from "./sidebarDnd";
import { createSidebarSection, SidebarSectionsContext } from "./sidebarSectionsContext";
import {
  type SidebarEntry,
  SidebarDnd,
  SidebarSectionBlock,
  UnsortedHeader,
} from "./SidebarSections";
import { useBotHoverCard } from "./useBotHoverCard";
import { useBotRoster } from "./useBotRoster";
import { useSidebarBranches } from "./useSidebarBranches";

/** One list for everything: the places that are nobody's, then the bots, the open one unfolded. */
export default function BotSidebar() {
  const { isMobile, setOpenMobile } = useSidebar();
  const onNavigate = isMobile ? () => setOpenMobile(false) : undefined;
  const roster = useBotRoster(onNavigate);
  const { sectionsApi, organized } = roster;
  const place = useOpenPlace();
  const waiting = useWaitingBots();
  const density = sidebarDensityFor(roster.botRows.length);
  const [showEmpty, setShowEmpty] = useState(false);
  const empty = organized.sections.filter((entry) => entry.items.length === 0).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={moveBetweenRows}>
      <SidebarTitleBar />
      <div className="shrink-0 px-3 pb-2">
        <SidebarSearchField />
      </div>
      <SidebarContent
        className="min-h-full"
        // Home, and what waits there, stay put while the bots scroll.
        fixedHeader={
          <div className="pb-1.5">
            <SidebarGroup role="presentation">
              <Destinations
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
          <BotSidebarList
            roster={roster}
            place={place}
            waiting={waiting}
            density={density}
            showEmptySections={showEmpty}
            onNavigate={onNavigate}
          />
          <div className="mt-auto pt-2">
            <ArchivedBotList />
          </div>
        </SidebarGroup>
      </SidebarContent>
      <OffscreenWaiting />
      <SidebarFooter>
        <SidebarNotices />
        <div className="flex min-w-0 items-center gap-1">
          <Button variant="ghost-muted" size="sm" onClick={openCreateBotDialog}>
            <PlusIcon />
            New bot
          </Button>
          <SidebarStatus />
          <SidebarMoreMenu>
            {roster.sectionsLoaded ? (
              <MenuItem onClick={() => createSidebarSection(sectionsApi)}>
                <FolderPlusIcon />
                New section
              </MenuItem>
            ) : null}
            {empty > 0 ? (
              <MenuItem onClick={() => setShowEmpty(!showEmpty)}>
                <FolderIcon />
                {showEmpty ? "Hide" : "Show"} empty sections
              </MenuItem>
            ) : null}
          </SidebarMoreMenu>
        </div>
      </SidebarFooter>
    </div>
  );
}

/** Up and Down go from row to row, over the buttons that Tab stops at. */
function moveBetweenRows(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (step === 0 || event.defaultPrevented) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-sidebar-row]")];
  const current = (event.target as HTMLElement)
    .closest("li")
    ?.querySelector<HTMLElement>("[data-sidebar-row]");
  const next = current ? rows[rows.indexOf(current) + step] : undefined;
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/** The bots alone, for the narrow Home that has no room for a sidebar. */
export function BotListPanel() {
  const roster = useBotRoster();
  return (
    <div onKeyDown={moveBetweenRows}>
      <BotSidebarList
        roster={roster}
        place={useOpenPlace()}
        waiting={useWaitingBots()}
        density={sidebarDensityFor(roster.botRows.length)}
        showEmptySections={false}
        onNavigate={undefined}
      />
    </div>
  );
}

function BotSidebarList(props: {
  readonly roster: ReturnType<typeof useBotRoster>;
  readonly place: OpenPlace;
  readonly waiting: ReadonlyMap<string, number>;
  readonly density: SidebarDensity;
  readonly showEmptySections: boolean;
  readonly onNavigate: (() => void) | undefined;
}) {
  const { roster, place, onNavigate } = props;
  const { sectionsApi, organized } = roster;
  const branches = useSidebarBranches(place.botKey);
  const pathname = useLocation({ select: (location) => location.pathname });
  const card = useBotHoverCard(`${pathname} ${useSidebarVisibility()}`);
  const machineKinds = useEnvironmentMachines();
  const homeEnvironmentId = usePrimaryEnvironmentId();
  // Only a bot on another machine is worth telling apart from the ones on this one.
  const machineOf = (row: BotRow) =>
    row.environmentId === homeEnvironmentId ||
    roster.botRows.every((bot) => bot.environmentId === row.environmentId)
      ? null
      : {
          kind: machineKinds.get(row.environmentId) ?? ("server" as const),
          label: row.machineLabel ?? "Unknown machine",
        };
  // A new section stays in sight while it is still empty.
  const [madeId, setMadeId] = useState<SidebarSectionId | null>(null);
  const { editingSectionId } = sectionsApi;
  if (editingSectionId !== null && editingSectionId !== madeId) setMadeId(editingSectionId);
  const shown = organized.sections.filter(
    (entry) => entry.items.length > 0 || entry.section.id === madeId,
  );
  const empty = organized.sections.filter((entry) => !shown.includes(entry));
  const bot = (row: BotRow, sectionId: SidebarSectionId | null, pinned = false) => (
    <BotSidebarRow
      key={row.key}
      row={row}
      sectionId={sectionId}
      pinned={pinned}
      density={props.density}
      place={place}
      waiting={props.waiting.get(row.key) ?? 0}
      jumpLabel={roster.jumpLabelByKey.get(row.key) ?? null}
      machine={machineOf(row)}
      branches={branches}
      card={card}
      onNavigate={onNavigate}
      onOpen={() => {
        onNavigate?.();
        void roster.openBot(row);
      }}
      menuOpen={roster.menuKey === row.key}
      onContextMenu={(event) => {
        card.close();
        void roster.showContextMenu(row, event);
      }}
    />
  );
  const section = (entry: (typeof organized.sections)[number]) => (
    <SidebarSectionBlock
      key={entry.section.id}
      entry={entry}
      index={organized.sections.indexOf(entry)}
      openBotKey={place.botKey}
      waiting={props.waiting}
      renderItem={(item: SidebarEntry, sectionId) => bot(item.row, sectionId)}
    />
  );
  return (
    <SidebarSectionsContext value={sectionsApi}>
      <SidebarDnd sections={organized.sections}>
        <div {...branches.listProps}>
          <div
            className="flex flex-col"
            // Rows slide out from under the pointer, so a card would point at the wrong one.
            onWheel={card.close}
          >
            {roster.botRows.length === 0 ? (
              <NoBots />
            ) : roster.pinned.length > 0 ? (
              <ul aria-label="Pinned bots" className="flex flex-col gap-px">
                {roster.pinned.map((row) => bot(row, null, true))}
              </ul>
            ) : null}
            {shown.map(section)}
            {roster.unsorted.length > 0 ? (
              <>
                {shown.length > 0 || roster.pinned.length > 0 ? (
                  <UnsortedHeader label={shown.length > 0 ? "Everyone else" : "Bots"} />
                ) : null}
                <ul aria-label="Bots" className="flex flex-col gap-px">
                  {roster.unsorted.map((row) => bot(row, null))}
                </ul>
              </>
            ) : null}
            <EmptySections shown={props.showEmptySections}>{empty.map(section)}</EmptySections>
          </div>
          {/* In here, a pointer on the card is still in the list, and the rows behind it keep still. */}
          <BotHoverCard
            state={card}
            rows={roster.botRows}
            machineOf={(row) => machineOf(row)?.label ?? null}
            onNavigate={onNavigate}
          />
        </div>
      </SidebarDnd>
    </SidebarSectionsContext>
  );
}

/** Sections nobody is in only take up space, so they wait to be asked for or dragged to. */
function EmptySections(props: { readonly shown: boolean; readonly children: ReactNode }) {
  const dragging = useSidebarItemDragActive();
  return props.shown || dragging ? props.children : null;
}

function NoBots() {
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

/** The places that belong to no one bot. */
function Destinations(props: {
  readonly place: OpenPlace;
  readonly density: SidebarDensity;
  readonly waiting: number;
  readonly onNavigate: (() => void) | undefined;
}) {
  const environments = useAllEnvironmentArtifacts();
  return (
    <ul aria-label="Boops" className="flex list-none flex-col gap-px">
      <Destination
        to="/"
        icon={HouseIcon}
        label="Home"
        description={props.waiting > 0 ? `Home, ${props.waiting} waiting for you` : "Home"}
        active={props.place.page === "home"}
        density={props.density}
        onNavigate={props.onNavigate}
      >
        {props.waiting > 0 ? <WaitingCount count={props.waiting} /> : null}
      </Destination>
      {environments.some((environment) => environment.allowed) ? (
        <Destination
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

function Destination(props: {
  readonly to: "/" | "/artifacts";
  readonly icon: LucideIcon;
  readonly label: string;
  readonly description: string;
  readonly active: boolean;
  readonly density: SidebarDensity;
  readonly onNavigate: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const Icon = props.icon;
  return (
    <li>
      <Link
        to={props.to}
        // Otherwise Home counts as open everywhere, and Artifacts on each of its pages.
        activeOptions={{ exact: true }}
        aria-label={props.description}
        aria-current={props.active ? "page" : undefined}
        data-active={props.active}
        data-sidebar-row=""
        className={cn(
          SIDEBAR_ROW_CLASS,
          "h-8.5 gap-1.5 rounded-xl pe-2 ps-1 font-medium text-sidebar-foreground text-sm data-[active=true]:bg-sidebar-row-active",
        )}
        onClick={props.onNavigate}
      >
        <span
          className="flex shrink-0 justify-center"
          style={{ width: SIDEBAR_FACE_SIZE[props.density] }}
        >
          <Icon aria-hidden className="size-4.5 text-sidebar-foreground/75" />
        </span>
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        {props.children}
      </Link>
    </li>
  );
}
