import type {
  ArtifactId,
  ArtifactVersion,
  EnvironmentId,
  ProjectId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import type { ArtifactPointPick } from "@t3tools/shared/artifactPoint";
import { htmlRenderFileName } from "@t3tools/shared/htmlRender";
import {
  EllipsisIcon,
  FileTextIcon,
  FullscreenIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { useAssetUrlRefresh } from "~/assets/assetUrls";
import { useBotRows } from "~/hooks/useBotRows";
import { useLongLivedAssetUrl } from "~/assets/longLivedAssetUrls";
import { cn } from "~/lib/utils";
import { ensureLocalApi } from "~/localApi";
import { useRightPanelStore } from "~/rightPanelStore";
import { useArtifact, useArtifactCommands, useArtifacts } from "~/state/artifacts";
import { useQuietThreadShell } from "~/state/entities";

import { isElectron } from "../../env";
import { HtmlRenderDialog } from "../chat/HtmlRenderDialog";
import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  ArtifactPointPanel,
  ArtifactPointToggle,
  useArtifactPointThread,
} from "./ArtifactPointPanel";
import { ArtifactSharePopover } from "./ArtifactSharePopover";
import { compareArtifacts } from "./artifactThumbnails";
import { ArtifactTile } from "./ArtifactTile";

const MIN_URL_LIFE_MS = 5 * 60_000;

export function ArtifactsEmpty(props: { readonly title: string; readonly description: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileTextIcon />
        </EmptyMedia>
        <EmptyTitle>{props.title}</EmptyTitle>
        <EmptyDescription>{props.description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function ArtifactsUnavailable() {
  return (
    <ArtifactsEmpty
      title="Artifacts are unavailable"
      description="Only the owner of this machine can see its bots' artifacts."
    />
  );
}

/** The current bot's artifacts, or every bot's. */
export function ArtifactsListPanel(props: { readonly threadRef: ScopedThreadRef }) {
  const { threadRef } = props;
  const { environmentId } = threadRef;
  const projectId = useQuietThreadShell(threadRef)?.projectId ?? null;
  const { allowed, artifacts, loaded, error } = useArtifacts(environmentId);
  const bots = new Map(useBotRows().map((row) => [row.key, row]));
  const [allBots, setAllBots] = useState(false);
  const shown = artifacts
    .filter((artifact) => allBots || artifact.projectId === projectId)
    .toSorted(compareArtifacts);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 px-4">
        <h2 className="min-w-0 flex-1 truncate font-semibold text-sm">Artifacts</h2>
        {allowed ? (
          <label className="flex cursor-pointer items-center gap-2 text-muted-foreground text-xs">
            All bots
            <Switch size="sm" checked={allBots} onCheckedChange={setAllBots} />
          </label>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-6">
        {!allowed ? (
          <ArtifactsUnavailable />
        ) : !loaded ? (
          error === null ? null : (
            <ArtifactsEmpty title="Could not load artifacts" description={error} />
          )
        ) : shown.length === 0 ? (
          <ArtifactsEmpty
            title="No artifacts yet"
            description="Ask this bot for a page, like a checklist or a plan, and it lands here. You can also save any page it shows in a conversation."
          />
        ) : (
          <ul className="grid list-none grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-4 gap-y-6">
            {shown.map((artifact) => (
              <li key={artifact.id} className="min-w-0">
                <ArtifactTile
                  environmentId={environmentId}
                  artifact={artifact}
                  bot={allBots ? bots.get(`${environmentId}:${artifact.projectId}`) : undefined}
                  onOpen={() => useRightPanelStore.getState().openArtifact(threadRef, artifact.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The bar over an artifact: a page's top bar, or a strip in the side panel. */
function ViewerBar(props: {
  readonly page: boolean;
  readonly indent: boolean;
  readonly children: ReactNode;
}) {
  return props.page ? (
    <WorkspacePageHeader electron={isElectron}>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{props.children}</div>
    </WorkspacePageHeader>
  ) : (
    <div
      className={cn(
        "flex h-9 shrink-0 items-center gap-1 border-b border-border pr-1",
        props.indent ? "pl-3" : "pl-1",
      )}
    >
      {props.children}
    </div>
  );
}

/** One artifact, filling the pane. A null version follows the newest. */
export function ArtifactViewerPanel(props: {
  readonly environmentId: EnvironmentId;
  /** The thread the viewer sits beside, where its links open. */
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly artifactId: ArtifactId;
  readonly version?: number | undefined;
  readonly onClose: () => void;
  readonly leading?: ReactNode;
  /** Who made it, after the title. */
  readonly maker?: ReactNode;
  /** Fills the main area instead of the side panel. */
  readonly page?: boolean;
}) {
  const { environmentId, page = false } = props;
  const { allowed, artifact, loaded, error } = useArtifact(environmentId, props.artifactId);
  const { remove, setPinned } = useArtifactCommands();
  const [pickedVersion, setPickedVersion] = useState<number | null>(props.version ?? null);
  const [deleting, setDeleting] = useState(false);

  if (artifact === null) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {props.leading !== undefined ? (
          <ViewerBar page={page} indent={false}>
            {props.leading}
          </ViewerBar>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
          {!allowed ? (
            <ArtifactsUnavailable />
          ) : loaded ? (
            <ArtifactsEmpty
              title="Artifact not found"
              description="It was deleted, or belongs to another machine."
            />
          ) : error !== null ? (
            <ArtifactsEmpty title="Could not load the artifact" description={error} />
          ) : null}
        </div>
      </div>
    );
  }

  const latest = artifact.versions.at(-1);
  const version =
    artifact.versions.find((entry) => entry.version === pickedVersion) ?? latest ?? null;
  const pinned = artifact.pinnedAt != null;
  const deleteArtifact = async () => {
    const confirmed = await ensureLocalApi()
      .dialogs.confirm(
        `Delete "${artifact.title}" and all its versions, saved data and refresh routines?`,
        {
          variant: "destructive",
        },
      )
      .catch(() => false);
    if (!confirmed) return;
    setDeleting(true);
    const removed = await remove(environmentId, { artifactId: artifact.id });
    setDeleting(false);
    if (removed) props.onClose();
  };

  const actions = (
    <>
      {artifact.versions.length > 1 && version !== null ? (
        <Select
          value={version.version}
          onValueChange={(value) => {
            if (value !== null) setPickedVersion(value === latest?.version ? null : value);
          }}
        >
          <SelectTrigger size="xs" variant="ghost" aria-label="Version">
            <SelectValue>{(value: number) => `Version ${value}`}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {artifact.versions.toReversed().map((entry) => (
              <SelectItem key={entry.version} value={entry.version}>
                Version {entry.version}
                {entry === latest ? " (latest)" : ""}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
      <ArtifactSharePopover environmentId={environmentId} artifact={artifact} />
      <Menu>
        <MenuTrigger
          render={<Button variant="ghost" size="icon-xs" aria-label="More artifact actions" />}
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem
            onClick={() =>
              void setPinned(environmentId, { artifactId: artifact.id, pinned: !pinned })
            }
          >
            {pinned ? <PinOffIcon /> : <PinIcon />}
            {pinned ? "Unpin from mobile menu" : "Pin to mobile menu"}
          </MenuItem>
          <MenuSeparator />
          <MenuItem variant="destructive" disabled={deleting} onClick={() => void deleteArtifact()}>
            <Trash2Icon />
            Delete artifact
          </MenuItem>
        </MenuPopup>
      </Menu>
    </>
  );
  return (
    <ArtifactPage
      key={version?.attachmentId ?? "none"}
      artifactId={artifact.id}
      environmentId={environmentId}
      projectId={artifact.projectId}
      version={version}
      attachmentId={version?.attachmentId ?? null}
      title={artifact.title}
      threadRef={props.threadRef}
      leading={props.leading}
      maker={props.maker}
      actions={actions}
      page={page}
    />
  );
}

function ArtifactPage(props: {
  readonly artifactId: ArtifactId;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly version: ArtifactVersion | null;
  readonly attachmentId: string | null;
  readonly title: string;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly leading: ReactNode;
  readonly maker: ReactNode;
  readonly actions: ReactNode;
  readonly page: boolean;
}) {
  const resource = {
    _tag: "attachment" as const,
    attachmentId: props.attachmentId ?? "",
    fileName: htmlRenderFileName(props.title),
    mimeType: "text/html",
    disposition: "inline" as const,
  };
  // The frame keeps the first URL it loads, so later mints do not reload the page.
  const [loaded, setLoaded] = useState<{ src: string; expiresAt: number } | null>(null);
  const assetUrl = useLongLivedAssetUrl(
    loaded === null && props.attachmentId !== null ? props.environmentId : null,
    resource,
  );
  if (loaded === null && assetUrl._tag === "Success") {
    setLoaded({ src: assetUrl.url, expiresAt: assetUrl.expiresAt });
  }
  const refresh = useAssetUrlRefresh(props.environmentId, resource);
  const [expandedSrc, setExpandedSrc] = useState<string | null>(null);
  // Only pages served with the point script report ready; the frame remounts with each version.
  const [pointReady, setPointReady] = useState(false);
  const [pointing, setPointing] = useState(false);
  const [pick, setPick] = useState<ArtifactPointPick | null>(null);
  const pointInputRef = useRef<HTMLTextAreaElement>(null);
  const pointThread = useArtifactPointThread({
    environmentId: props.environmentId,
    projectId: props.projectId,
    threadId: props.version?.threadId ?? null,
  });
  const canPoint = pointReady && pointThread !== null && props.version !== null;
  const setPointMode = (enabled: boolean) => {
    setPointing(enabled);
    setPick(null);
  };

  const dataTarget =
    props.attachmentId === null
      ? undefined
      : {
          environmentId: props.environmentId,
          artifactId: props.artifactId,
          attachmentId: props.attachmentId,
        };
  const openFullScreen = async () => {
    if (loaded === null) return;
    const url =
      loaded.expiresAt - Date.now() > MIN_URL_LIFE_MS
        ? loaded.src
        : await refresh().catch(() => null);
    if (url !== null) setExpandedSrc(url);
    else
      toastManager.add({
        type: "error",
        title: "Page unavailable",
        description: "Reconnect to the environment and try again.",
      });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewerBar page={props.page} indent={props.leading === undefined}>
        {props.leading}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* In the side panel its tab already carries the title. */}
          {props.page ? (
            <span className="truncate font-semibold text-sm">{props.title}</span>
          ) : props.version !== null ? (
            <span className="truncate text-muted-foreground text-xs">
              Updated <RelativeTime timestamp={props.version.createdAt} />
            </span>
          ) : null}
          {props.maker}
        </div>
        {canPoint ? (
          <ArtifactPointToggle pressed={pointing} onPressedChange={setPointMode} />
        ) : null}
        {props.actions}
        {/* The side panel has its own way to grow. */}
        {props.page ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Open full screen"
                  disabled={loaded === null}
                  onClick={() => void openFullScreen()}
                />
              }
            >
              <FullscreenIcon />
            </TooltipTrigger>
            <TooltipPopup side="bottom">Open full screen</TooltipPopup>
          </Tooltip>
        ) : null}
      </ViewerBar>
      {loaded !== null ? (
        <div
          className={cn(
            "relative flex min-h-0 flex-1 flex-col",
            props.page && "border-border/60 border-t",
          )}
        >
          <HtmlRenderDocument
            src={loaded.src}
            title={props.title}
            dataTarget={dataTarget}
            threadRef={props.threadRef}
            className="block min-h-0 w-full flex-1"
            point={!canPoint || !pointing ? "off" : pick === null ? "picking" : "picked"}
            onPointReady={() => setPointReady(true)}
            onPointPick={(next) => {
              setPick(next);
              pointInputRef.current?.focus();
            }}
          />
          {canPoint && pointing && pick !== null ? (
            <ArtifactPointPanel
              thread={pointThread}
              artifactId={props.artifactId}
              title={props.title}
              version={props.version.version}
              pick={pick}
              besideThreadId={props.threadRef?.threadId}
              inputRef={pointInputRef}
              onClose={() => setPick(null)}
              onSent={() => setPointMode(false)}
            />
          ) : null}
        </div>
      ) : assetUrl._tag === "Failure" ? (
        <p className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground text-xs">
          Unable to load {props.title}
        </p>
      ) : null}
      {expandedSrc !== null ? (
        <HtmlRenderDialog
          src={expandedSrc}
          title={props.title}
          dataTarget={dataTarget}
          threadRef={props.threadRef}
          onClose={() => setExpandedSrc(null)}
        />
      ) : null}
    </div>
  );
}
