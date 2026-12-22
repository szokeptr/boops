import { type BotRow, botAttention } from "@t3tools/client-runtime/state/bot-list";
import type { SidebarSectionId } from "@t3tools/contracts";
import {
  AppWindowIcon,
  FolderPlusIcon,
  MessageCircleIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { type MouseEvent, type ReactNode, use, useState } from "react";

import { cn } from "../../lib/utils";
import { ArchivedBotList } from "../bots/ArchivedBotList";
import { BotAvatar } from "../bots/BotAvatar";
import { botRowLabel, coatStyle } from "../bots/BotList";
import { BOT_ATTENTION_DOT, BotStatusLabel } from "../bots/BotStatusLabel";
import { botRowAvatarStatus } from "../bots/BotStatusLine";
import { sidebarEntryDndClassName, useSidebarEntryDnd } from "../bots/sidebarDnd";
import { createSidebarSection, SidebarSectionsContext } from "../bots/sidebarSectionsContext";
import {
  type SidebarEntry,
  SidebarDnd,
  SidebarSectionBlock,
  UnsortedHeader,
} from "../bots/SidebarSections";
import { botKey, type useBotRoster } from "../bots/useBotRoster";
import { useLastActivityAt } from "../bots/useBotRow";
import { openCreateBotDialog } from "../CreateBotDialog";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { Dialog, DialogFullscreenPopup, DialogTitle } from "../ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { ScrollArea } from "../ui/scroll-area";
import { setEveryoneOpen, useEveryoneStore } from "./everyoneStore";
import { type NavPlace, useBotPlaces, useBotQuestion, useWaitingBots } from "./navPlace";

const GRID_CLASS = "grid! grid-cols-[repeat(auto-fill,minmax(16.5rem,1fr))] gap-2.5!";

/** Every bot at once, over the whole window: where they are found, sorted and picked. */
export function Everyone(props: {
  readonly roster: ReturnType<typeof useBotRoster>;
  readonly place: NavPlace;
}) {
  const { roster } = props;
  const waiting = useWaitingBots();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const found = roster.rows.filter((row) => row.name.toLowerCase().includes(needle));
  const open = useEveryoneStore((state) => state.open);
  const close = () => {
    setQuery("");
    setEveryoneOpen(false);
  };
  const pick = (row: BotRow) => {
    close();
    void roster.openBot(row);
  };
  const { organized, sectionsApi } = roster;
  const card = (row: BotRow, sectionId: SidebarSectionId | null) => (
    <EveryoneCard
      key={row.key}
      row={row}
      sectionId={sectionId}
      active={props.place.botKey === row.key}
      waiting={waiting.has(row.key)}
      onOpen={() => pick(row)}
      onContextMenu={(event) => void roster.showContextMenu(row, event)}
    />
  );
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setEveryoneOpen(true) : close())}>
      <DialogFullscreenPopup>
        <SidebarSectionsContext value={sectionsApi}>
          <ScrollArea className="min-h-0 flex-1">
            <div className="mx-auto flex w-full max-w-6xl flex-col px-6 pt-16 pb-16 sm:px-10">
              <header className="flex items-center justify-between gap-4 pb-6">
                <DialogTitle size="page">Everyone</DialogTitle>
                <div className="flex items-center gap-2">
                  <div className="w-52 max-w-full">
                    <InputGroup>
                      <InputGroupAddon>
                        <SearchIcon />
                      </InputGroupAddon>
                      <InputGroupInput
                        autoFocus
                        type="search"
                        aria-label="Find a bot"
                        placeholder="Find a bot"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && needle !== "" && found[0]) pick(found[0]);
                        }}
                      />
                    </InputGroup>
                  </div>
                  {roster.sectionsLoaded ? <NewSection /> : null}
                  <Button variant="outline" onClick={openCreateBotDialog}>
                    <PlusIcon />
                    New bot
                  </Button>
                  <Button variant="ghost" size="icon" aria-label="Close" onClick={close}>
                    <XIcon />
                  </Button>
                </div>
              </header>
              {needle === "" ? (
                <SidebarDnd sections={organized.sections} axis="x">
                  <div className="flex flex-col gap-4">
                    {roster.pinned.length > 0 ? (
                      <ul aria-label="Pinned bots" className={cn("list-none", GRID_CLASS)}>
                        {roster.pinned.map((row) => card(row, null))}
                      </ul>
                    ) : null}
                    {organized.sections.map((entry, index) => (
                      <SidebarSectionBlock
                        key={entry.section.id}
                        entry={entry}
                        index={index}
                        headerVariant="plain"
                        listClassName={GRID_CLASS}
                        emptyHint="Nobody here yet. Drag a bot over, or right-click one."
                        renderItem={(item: SidebarEntry, sectionId) => card(item.row, sectionId)}
                      />
                    ))}
                    {roster.unsorted.length > 0 ? (
                      <section aria-label="Bots" className="flex flex-col gap-px">
                        {roster.pinned.length + organized.sections.length > 0 ? (
                          <UnsortedHeader label="Everyone else" variant="plain" />
                        ) : null}
                        <ul className={cn("list-none", GRID_CLASS)}>
                          {roster.unsorted.map((row) => card(row, null))}
                        </ul>
                      </section>
                    ) : null}
                  </div>
                </SidebarDnd>
              ) : found.length > 0 ? (
                <SidebarDnd sections={[]} axis="x">
                  <ul aria-label="Matching bots" className={cn("list-none", GRID_CLASS)}>
                    {found.map((row) => card(row, null))}
                  </ul>
                </SidebarDnd>
              ) : (
                <p className="text-muted-foreground text-sm">No bot goes by that name.</p>
              )}
              <div className="max-w-sm pt-8">
                <ArchivedBotList />
              </div>
            </div>
          </ScrollArea>
        </SidebarSectionsContext>
      </DialogFullscreenPopup>
    </Dialog>
  );
}

function NewSection() {
  const sections = use(SidebarSectionsContext);
  if (sections === null) return null;
  return (
    <Button variant="ghost-muted" onClick={() => createSidebarSection(sections)}>
      <FolderPlusIcon />
      New section
    </Button>
  );
}

function EveryoneCard(props: {
  readonly row: BotRow;
  readonly sectionId: SidebarSectionId | null;
  readonly active: boolean;
  readonly waiting: boolean;
  readonly onOpen: () => void;
  readonly onContextMenu: (event: MouseEvent) => void;
}) {
  const { row } = props;
  const places = useBotPlaces(row, null);
  const { setNodeRef, listeners, isDragging, dropEdge } = useSidebarEntryDnd(
    { kind: "item", key: botKey(row), label: row.name },
    props.sectionId,
  );
  const question = useBotQuestion(row);
  const lastActivityAt = useLastActivityAt(row);
  const attention = props.waiting ? "needs-you" : botAttention(row);
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      style={coatStyle(row)}
      data-bot-greets=""
      className={cn("list-none", sidebarEntryDndClassName({ isDragging, dropEdge }, "x"))}
    >
      <button
        type="button"
        aria-label={botRowLabel(row)}
        aria-current={props.active ? "page" : undefined}
        className={cn(
          "flex size-full cursor-pointer items-start gap-3 rounded-2xl bg-(--bot-coat)/10 p-3 text-start outline-none transition-colors hover:bg-(--bot-coat)/18 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          props.active && "bg-(--bot-coat)/26 hover:bg-(--bot-coat)/26",
        )}
        onClick={props.onOpen}
        onContextMenu={props.onContextMenu}
      >
        <BotAvatar avatar={row.avatar} name={row.name} size={64} {...botRowAvatarStatus(row)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
          <span className="flex items-baseline gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                attention === null ? "font-semibold" : "font-bold",
              )}
            >
              {row.name}
            </span>
            <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
              <RelativeTime compact timestamp={lastActivityAt} />
            </span>
            {attention === null ? null : (
              <span
                aria-hidden
                className={cn(
                  "shrink-0 self-center rounded-full",
                  attention === "needs-you" ? "size-2.5" : "size-2",
                  BOT_ATTENTION_DOT[attention].className,
                )}
              />
            )}
          </span>
          <span
            className={cn(
              "line-clamp-2 min-h-10 text-sm",
              question === null ? "text-muted-foreground" : "font-medium",
            )}
          >
            {row.status === "needs-you" || row.status === "working" ? (
              <BotStatusLabel status={row.status} />
            ) : (
              (question?.title ?? row.lastMessagePreview ?? "Say hello")
            )}
          </span>
          <span className="flex items-center gap-3 pt-1 empty:hidden text-muted-foreground text-xs">
            {places.side.length > 0 ? (
              <CardCount icon={<MessageCircleIcon />} count={places.side.length + 1} what="chat" />
            ) : null}
            {places.artifacts.length > 0 ? (
              <CardCount icon={<AppWindowIcon />} count={places.artifacts.length} what="artifact" />
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function CardCount(props: {
  readonly icon: ReactNode;
  readonly count: number;
  readonly what: string;
}) {
  return (
    <span className="flex items-center gap-1 tabular-nums [&_svg]:size-3.5 [&_svg]:opacity-70">
      {props.icon}
      {props.count} {props.what}
      {props.count === 1 ? "" : "s"}
    </span>
  );
}
