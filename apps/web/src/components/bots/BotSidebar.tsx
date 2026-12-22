import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { EnvironmentId, EnvironmentMachineKind, SidebarSectionId } from "@t3tools/contracts";
import { PlusIcon, SearchIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { openCreateBotDialog } from "../CreateBotDialog";
import { isElectron } from "../../env";
import { useEnvironmentMachines, usePrimaryEnvironmentId } from "../../state/environments";
import { Button } from "../ui/button";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { SidebarContent, SidebarGroup, useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ArchivedBotList } from "./ArchivedBotList";
import { BotList, BotListRow } from "./BotList";
import { SidebarDestinations } from "./SidebarDestinations";
import { useSidebarEntryDnd } from "./sidebarDnd";
import { SidebarSectionsContext } from "./sidebarSectionsContext";
import {
  NewSectionButton,
  type SidebarEntry,
  SidebarDnd,
  SidebarSectionBlock,
  UnsortedHeader,
} from "./SidebarSections";
import { botKey, useBotRoster } from "./useBotRoster";

/** Bots, in the viewer's own sections first, then the rest by activity. */
export function BotListPanel({
  onNavigate,
  quiet = false,
}: {
  readonly onNavigate?: () => void;
  /** Plain headings and rows alone, for a list that stands beside the bots' faces. */
  readonly quiet?: boolean;
}) {
  const {
    botRows,
    pinned,
    organized,
    unsorted: unsortedBots,
    sectionsApi,
    sectionsLoaded: layoutLoaded,
    activeKey,
    jumpLabelByKey,
    openBot,
    showContextMenu: showBotContextMenu,
  } = useBotRoster(onNavigate, { navigation: quiet });
  const headerVariant = quiet ? "plain" : "default";
  const machineKindById = useEnvironmentMachines();
  const showMachineBadges = new Set(botRows.map((row) => row.environmentId)).size > 1;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const rowProps = {
    homeEnvironmentId: primaryEnvironmentId,
    showMachineBadges,
    machineKindById,
    jumpLabelByKey,
    activeKey,
    ...(onNavigate ? { onNavigate } : {}),
    onStartConversation: (row: BotRow) => {
      onNavigate?.();
      void openBot(row);
    },
    onContextMenu: (row: BotRow, event: MouseEvent) => void showBotContextMenu(row, event),
  };
  const renderEntry = (item: SidebarEntry, sectionId: SidebarSectionId | null) => (
    <DraggableBotRow key={item.sidebarKey} row={item.row} sectionId={sectionId} {...rowProps} />
  );

  return (
    <SidebarSectionsContext value={sectionsApi}>
      <SidebarDnd sections={organized.sections}>
        <div className="flex flex-col">
          {botRows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
              <span>No bots yet</span>
              <AddBotButton />
            </div>
          ) : pinned.length > 0 ? (
            <BotList
              pinnedRows={quiet ? [] : pinned}
              rows={quiet ? pinned : []}
              activeKey={activeKey}
              homeEnvironmentId={primaryEnvironmentId}
              showMachineBadges={showMachineBadges}
              machineKindById={machineKindById}
              jumpLabelByKey={jumpLabelByKey}
              {...(onNavigate ? { onNavigate } : {})}
              onStartConversation={rowProps.onStartConversation}
              onContextMenu={rowProps.onContextMenu}
            />
          ) : null}
          {organized.sections.map((entry, index) => (
            <SidebarSectionBlock
              key={entry.section.id}
              entry={entry}
              index={index}
              headerVariant={headerVariant}
              renderItem={renderEntry}
            />
          ))}
          {unsortedBots.length > 0 ? (
            <>
              {organized.sections.length > 0 ? (
                <UnsortedHeader label="Bots" variant={headerVariant} />
              ) : null}
              <ul aria-label="Bots" className="flex flex-col gap-px">
                {unsortedBots.map((row) => renderEntry({ sidebarKey: botKey(row), row }, null))}
              </ul>
            </>
          ) : null}
          {layoutLoaded ? <NewSectionButton /> : null}
        </div>
      </SidebarDnd>
    </SidebarSectionsContext>
  );
}

function DraggableBotRow(
  props: Omit<
    ComponentProps<typeof BotListRow>,
    "dnd" | "isActive" | "jumpLabel" | "showMachineBadge" | "machineKind" | "onNavigate"
  > & {
    readonly sectionId: SidebarSectionId | null;
    readonly activeKey: string | null;
    readonly homeEnvironmentId: EnvironmentId | null;
    readonly showMachineBadges: boolean;
    readonly machineKindById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
    readonly jumpLabelByKey: ReadonlyMap<string, string>;
    readonly onNavigate?: () => void;
  },
) {
  const { row } = props;
  const dnd = useSidebarEntryDnd(
    { kind: "item", key: botKey(row), label: row.name },
    props.sectionId,
  );
  return (
    <BotListRow
      row={row}
      isActive={props.activeKey === row.key}
      showMachineBadge={props.showMachineBadges && row.environmentId !== props.homeEnvironmentId}
      machineKind={props.machineKindById.get(row.environmentId) ?? "server"}
      jumpLabel={props.jumpLabelByKey.get(row.key) ?? null}
      onNavigate={props.onNavigate}
      onStartConversation={props.onStartConversation}
      onContextMenu={props.onContextMenu}
      dnd={dnd}
    />
  );
}

function AddBotButton() {
  return (
    <Button size="sm" variant="outline" onClick={openCreateBotDialog}>
      <PlusIcon className="size-4" />
      Add bot
    </Button>
  );
}

export default function BotSidebar() {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <>
      <SidebarChromeHeader
        isElectron={isElectron}
        actions={
          <>
            <SidebarHeaderRoundButton label="Search" onClick={() => openCommandPalette()}>
              <SearchIcon />
            </SidebarHeaderRoundButton>
            <SidebarHeaderRoundButton label="Add bot" onClick={openCreateBotDialog}>
              <PlusIcon />
            </SidebarHeaderRoundButton>
          </>
        }
      />
      <SidebarContent className="min-h-full">
        <SidebarGroup className="flex-1" role="presentation">
          <SidebarDestinations onNavigate={isMobile ? () => setOpenMobile(false) : undefined} />
          <BotListPanel {...(isMobile ? { onNavigate: () => setOpenMobile(false) } : {})} />
          <div className="mt-auto pt-2">
            <ArchivedBotList />
          </div>
        </SidebarGroup>
      </SidebarContent>
      <SidebarChromeFooter />
    </>
  );
}

function SidebarHeaderRoundButton(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="glass" size="icon-sm" aria-label={props.label} onClick={props.onClick} />
        }
      >
        {props.children}
      </TooltipTrigger>
      <TooltipPopup side="bottom">{props.label}</TooltipPopup>
    </Tooltip>
  );
}
