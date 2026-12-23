import {
  sharedContentRows,
  type SharedContentRow as MonthRow,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type {
  Artifact,
  EnvironmentId,
  ProjectId,
  SharedContentItem,
  SharedContentKind,
  SharedContentSummary,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { AppWindowIcon, FileIcon, ImageIcon, LinkIcon, type LucideIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { useArtifacts } from "~/state/artifacts";
import { useProject } from "~/state/entities";
import { useSharedContent, useSharedContentSummary } from "~/state/sharedContent";

import { isElectron } from "../../env";
import { ArtifactTile } from "../artifacts/ArtifactTile";
import { BotAvatar } from "../bots/BotAvatar";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import { AttachmentFilePreview } from "../files/AttachmentFilePreview";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { ScrollArea } from "../ui/scroll-area";
import { Spinner } from "../ui/spinner";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SharedContentRow } from "./SharedContentRow";
import { expandedSharedMedia, isSharedMedia, isSharedRow } from "./sharedMedia";
import { SharedMediaTile } from "./SharedMediaTile";
import { useShowSharedMessage } from "./useShowSharedMessage";

export type SharedContentTab = SharedContentKind | "artifact";

const TABS: ReadonlyArray<{
  readonly id: SharedContentTab;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly empty: { readonly title: string; readonly description: string };
}> = [
  {
    id: "media",
    label: "Media",
    icon: ImageIcon,
    empty: {
      title: "No photos or videos yet",
      description: "Pictures and videos you send, and the ones the bot shows you, land here.",
    },
  },
  {
    id: "file",
    label: "Files",
    icon: FileIcon,
    empty: {
      title: "No files yet",
      description: "Documents you attach and files the bot hands you land here.",
    },
  },
  {
    id: "link",
    label: "Links",
    icon: LinkIcon,
    empty: {
      title: "No links yet",
      description: "Links from your conversations land here, so you can find them again.",
    },
  },
  {
    id: "artifact",
    label: "Artifacts",
    icon: AppWindowIcon,
    empty: {
      title: "No artifacts yet",
      description: "Ask for a page, like a budget or a plan, and it lands here.",
    },
  },
];

export const parseSharedContentTab = (value: unknown): SharedContentTab =>
  TABS.find((tab) => tab.id === value)?.id ?? "media";

/** Everything shared with one bot, by kind. */
export function SharedContentPage(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tab: SharedContentTab;
}) {
  const { environmentId, projectId, tab } = props;
  const project = useProject({ environmentId, projectId });
  const summary = useSharedContentSummary(environmentId, projectId);
  const { artifacts, allowed } = useArtifacts(environmentId);
  const navigate = useNavigate();
  if (project === null) {
    return (
      <>
        <WorkspacePageHeader electron={isElectron} />
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>Bot not found</EmptyTitle>
            <EmptyDescription>
              It may have been removed, or its machine is offline.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    );
  }
  const own = artifacts.filter((artifact) => artifact.projectId === projectId);
  return (
    <>
      <WorkspacePageHeader electron={isElectron} />
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-5xl flex-col px-5 pt-1 pb-20 sm:px-8">
          <header data-bot-greets="" className="flex items-center gap-4">
            <BotAvatar
              avatar={project.avatar ?? null}
              name={project.title}
              status="idle"
              size={72}
            />
            <div className="min-w-0">
              <h1
                tabIndex={-1}
                data-workspace-focus-default
                className="truncate font-bold text-3xl tracking-tight outline-none"
              >
                Shared with {project.title}
              </h1>
              <p className="mt-1 text-muted-foreground text-sm">
                Everything you and {project.title} sent each other, across every conversation.
              </p>
            </div>
          </header>
          <SharedContentTabs
            selected={tab}
            counts={sharedCounts(summary, allowed ? own.length : null)}
            onSelect={(next) =>
              void navigate({
                to: "/bots/$environmentId/$projectId/shared",
                params: { environmentId, projectId },
                search: { tab: next },
                replace: true,
              })
            }
          />
          {tab === "artifact" ? (
            <SharedArtifacts environmentId={environmentId} artifacts={own} />
          ) : (
            <SharedContentOfKind key={tab} project={project} kind={tab} />
          )}
        </div>
      </ScrollArea>
    </>
  );
}

/** Counts by tab; null for a tab this connection may not see. */
function sharedCounts(
  summary: SharedContentSummary | null,
  artifacts: number | null,
): Readonly<Record<SharedContentTab, number | null | undefined>> {
  return {
    media: summary?.counts.media,
    file: summary?.counts.file,
    link: summary?.counts.link,
    artifact: artifacts,
  };
}

function SharedContentTabs(props: {
  readonly selected: SharedContentTab;
  readonly counts: Readonly<Record<SharedContentTab, number | null | undefined>>;
  readonly onSelect: (tab: SharedContentTab) => void;
}) {
  return (
    <div role="tablist" aria-label="Kind of shared content" className="mt-6 flex flex-wrap gap-1.5">
      {TABS.map(({ id, label, icon: Icon }) => {
        const count = props.counts[id];
        if (count === null) return null;
        const selected = props.selected === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => props.onSelect(id)}
            className={cn(
              "flex h-8 cursor-pointer items-center gap-1.5 rounded-full ps-2.5 pe-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              selected
                ? "bg-foreground text-background"
                : "bg-foreground/5 text-foreground/80 hover:bg-foreground/10 hover:text-foreground",
            )}
          >
            <Icon aria-hidden className="size-3.5 opacity-70" />
            {label}
            {count === undefined ? null : (
              <span className="text-xs tabular-nums opacity-60">{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function SharedContentOfKind(props: {
  readonly project: EnvironmentProject;
  readonly kind: SharedContentKind;
}) {
  const { project, kind } = props;
  const list = useSharedContent({
    environmentId: project.environmentId,
    projectId: project.id,
    kind,
  });
  return (
    <SharedContentList
      kind={kind}
      environmentId={project.environmentId}
      botName={project.title}
      list={list}
    />
  );
}

export function SharedContentList(props: {
  readonly kind: SharedContentKind;
  readonly environmentId: EnvironmentId;
  readonly botName: string;
  readonly list: ReturnType<typeof useSharedContent>;
}) {
  const { kind, environmentId, botName, list } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const showMessage = useShowSharedMessage(environmentId);
  if (!list.loaded) {
    return list.failed ? <LoadFailed onRetry={list.retry} /> : <Loading />;
  }
  if (list.items.length === 0) return <NothingShared tab={kind} />;

  const media = list.items.filter(isSharedMedia);
  const openMedia = media.findIndex((item) => item.id === openId);
  const openFile = list.items.find((item) => item.id === openId && item.body.kind === "file");
  return (
    <>
      <ByMonth items={list.items} at={(item) => item.sharedAt} keyOf={(item) => item.id}>
        {(items) =>
          kind === "media" ? (
            <ul className="grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-1.5">
              {items.filter(isSharedMedia).map((item) => (
                <li key={item.id} className="min-w-0">
                  <SharedMediaTile
                    environmentId={environmentId}
                    item={item}
                    onOpen={() => setOpenId(item.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="-mx-2 flex list-none flex-col">
              {items.filter(isSharedRow).map((item) => (
                <SharedContentRow
                  key={item.id}
                  item={item}
                  botName={botName}
                  onOpenFile={() => setOpenId(item.id)}
                  onShowInConversation={() => showMessage(item)}
                />
              ))}
            </ul>
          )
        }
      </ByMonth>
      {list.failed ? (
        <LoadFailed onRetry={list.retry} />
      ) : list.loadingMore || list.nextCursor !== null ? (
        <div key={list.items.length} ref={whenNear(list.loadMore)}>
          <Loading />
        </div>
      ) : null}
      {openMedia >= 0 ? (
        <ExpandedImageDialog
          preview={{
            index: openMedia,
            images: media.map((item) =>
              expandedSharedMedia(item, {
                environmentId,
                botName,
                onShowInConversation: () => showMessage(item),
              }),
            ),
          }}
          onIndexChange={(index) => {
            if (index >= media.length - NEAR_END) list.loadMore();
          }}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {openFile ? (
        <SharedFileDialog
          environmentId={environmentId}
          item={openFile}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </>
  );
}

const NEAR_END = 6;

/** A ref that calls back once its element comes within a screen of view. */
const whenNear = (reach: () => void) => (element: HTMLElement | null) => {
  if (element === null) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      reach();
    },
    { rootMargin: "800px" },
  );
  observer.observe(element);
  return () => observer.disconnect();
};

/** Sections by month, newest first, each heading staying in view while its month scrolls by. */
function ByMonth<Item>(props: {
  readonly items: ReadonlyArray<Item>;
  readonly at: (item: Item) => string;
  readonly keyOf: (item: Item) => string;
  readonly children: (items: ReadonlyArray<Item>) => ReactNode;
}) {
  const now = new Date(`${useNowMinute()}:00.000Z`);
  const rows = sharedContentRows(props.items, {
    columns: Number.POSITIVE_INFINITY,
    now,
    at: props.at,
    key: props.keyOf,
  });
  return (
    <div className="mt-6 flex flex-col gap-7">
      {rows.flatMap((row: MonthRow<Item>, index) => {
        const month = rows[index - 1];
        if (row.type !== "items" || month?.type !== "month") return [];
        return (
          <section key={month.key} aria-label={month.title}>
            <h2 className="sticky top-0 z-2 -mx-2 bg-background/92 px-2 pt-1 pb-2 font-semibold text-sm backdrop-blur-sm">
              {month.title}
            </h2>
            {props.children(row.items)}
          </section>
        );
      })}
    </div>
  );
}

function SharedArtifacts(props: {
  readonly environmentId: EnvironmentId;
  readonly artifacts: ReadonlyArray<Artifact>;
}) {
  if (props.artifacts.length === 0) return <NothingShared tab="artifact" />;
  return (
    <ByMonth
      items={props.artifacts.toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))}
      at={(artifact) => artifact.updatedAt}
      keyOf={(artifact) => artifact.id}
    >
      {(artifacts) => (
        <ul className="grid list-none grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-4 gap-y-6">
          {artifacts.map((artifact) => (
            <li key={artifact.id} className="min-w-0">
              <ArtifactTile environmentId={props.environmentId} artifact={artifact} />
            </li>
          ))}
        </ul>
      )}
    </ByMonth>
  );
}

/** A shared file, readable without leaving the page. */
function SharedFileDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SharedContentItem;
  readonly onClose: () => void;
}) {
  const { environmentId, item } = props;
  const { body } = item;
  if (body.kind !== "file" || body.source.type === "url") return null;
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogPopup
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="h-[min(86vh,56rem)] max-w-4xl overflow-hidden"
      >
        <DialogTitle className="sr-only">{body.name}</DialogTitle>
        <AttachmentFilePreview
          name={body.name}
          mimeType={body.mimeType}
          sizeBytes={item.sizeBytes ?? 0}
          asset={
            body.source.type === "attachment"
              ? { environmentId, attachmentId: body.source.attachmentId }
              : {
                  environmentId,
                  resource: {
                    _tag: "media-file",
                    threadId: item.threadId,
                    path: body.source.path,
                    disposition: "attachment",
                  },
                }
          }
          onClose={props.onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-12">
      <Spinner size="lg" tone="muted" />
    </div>
  );
}

function LoadFailed(props: { readonly onRetry: () => void }) {
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <XIcon />
        </EmptyMedia>
        <EmptyTitle>Could not load this</EmptyTitle>
        <EmptyDescription>Check that the bot’s machine is online.</EmptyDescription>
      </EmptyHeader>
      <Button size="sm" variant="outline" onClick={props.onRetry}>
        Try again
      </Button>
    </Empty>
  );
}

function NothingShared(props: { readonly tab: SharedContentTab }) {
  const tab = TABS.find((candidate) => candidate.id === props.tab)!;
  return (
    <Empty className="min-h-80">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <tab.icon />
        </EmptyMedia>
        <EmptyTitle>{tab.empty.title}</EmptyTitle>
        <EmptyDescription>{tab.empty.description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
