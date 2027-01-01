import type { ArtifactId, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { artifactVersionOnScreen } from "@t3tools/shared/artifactAsk";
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
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";

import { useBotRows } from "~/hooks/useBotRows";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useLongLivedAssetUrl } from "~/assets/longLivedAssetUrls";
import { cn } from "~/lib/utils";
import { ensureLocalApi } from "~/localApi";
import { RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY } from "~/rightPanelLayout";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { useArtifact, useArtifactCommands, useArtifacts } from "~/state/artifacts";
import { useQuietThreadShell } from "~/state/entities";

import { isElectron } from "../../env";
import { useOpenBot } from "../bots/useBotRoster";
import { HtmlRenderDialog } from "../chat/HtmlRenderDialog";
import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  ArtifactAskBar,
  isBesideTarget,
  useArtifactAsk,
  useArtifactAskTarget,
} from "./ArtifactAskBar";
import { ArtifactSharePopover } from "./ArtifactSharePopover";
import { compareArtifacts } from "./artifactThumbnails";
import { ArtifactTile } from "./ArtifactTile";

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

interface ArtifactPagePick {
  /** The version it was made on, by its page. */
  readonly on: string;
  readonly version: number;
  readonly pick: ArtifactPointPick;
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
  // The newest version when the reader last asked for a change, whose answer ends an earlier pick.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const ask = useArtifactAsk();
  const askTarget = useArtifactAskTarget(environmentId, artifact?.projectId ?? null);
  const openBot = useOpenBot();
  const maximized = useRightPanelStore(
    (store) => selectThreadRightPanelState(store.byThreadKey, props.threadRef ?? null).maximized,
  );
  // Too narrow for both, the panel is a sheet over the conversation.
  const sheet = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  // Only pages served with the point script report ready.
  const [pointReady, setPointReady] = useState<string | null>(null);
  const [pointing, setPointing] = useState(false);
  const [pick, setPick] = useState<ArtifactPagePick | null>(null);
  const scroll = useRef(0);
  const askInputRef = useRef<HTMLTextAreaElement>(null);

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
  // Opened at what was the newest version, so it goes on following it.
  if (latest !== undefined && pickedVersion === latest.version) setPickedVersion(null);
  const version = artifactVersionOnScreen(artifact.versions, pickedVersion, askedAt);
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
            setPickedVersion(value);
            setAskedAt(null);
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
  const attachmentId = version?.attachmentId ?? null;
  const canPoint = attachmentId !== null && pointReady === attachmentId && askTarget !== null;
  // The page shows the pick only where it was made; the message keeps it through a new version.
  const pickShown = pick !== null && pick.on === attachmentId;
  const setPointMode = (enabled: boolean) => {
    setPointing(enabled);
    setPick(null);
  };
  const frames =
    attachmentId === null ? null : (
      <ArtifactFrames
        artifactId={artifact.id}
        environmentId={environmentId}
        attachmentId={attachmentId}
        title={artifact.title}
        threadRef={props.threadRef}
        point={!canPoint || !pointing ? "off" : pickShown ? "picked" : "picking"}
        scroll={scroll}
        onPointReady={setPointReady}
        onPointPick={(on, next) => {
          setPick({ on, version: version?.version ?? 1, pick: next });
          askInputRef.current?.focus();
        }}
      />
    );
  const besideTarget = askTarget !== null && isBesideTarget(askTarget, props.threadRef);
  const askBar =
    askTarget === null || version === null ? null : (
      <ArtifactAskBar
        target={askTarget}
        ask={ask}
        artifact={{
          artifactId: artifact.id,
          title: artifact.title,
          version: pick?.version ?? version.version,
        }}
        beside={!expanded && maximized !== true && !sheet && besideTarget}
        canPoint={canPoint}
        pointing={pointing}
        onPointingChange={setPointMode}
        pick={pick?.pick ?? null}
        onClearPick={() => setPick(null)}
        onSent={() => {
          setPointMode(false);
          setAskedAt(latest?.version ?? null);
        }}
        onOpenConversation={() => {
          setExpanded(false);
          if (!besideTarget || props.threadRef === undefined) return void openBot(askTarget.bot);
          const panels = useRightPanelStore.getState();
          if (sheet) panels.close(props.threadRef);
          else panels.setMaximized(props.threadRef, false);
        }}
        inputRef={askInputRef}
      />
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewerBar page={page} indent={props.leading === undefined}>
        {props.leading}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* In the side panel its tab already carries the title. */}
          {page ? (
            <span className="truncate font-semibold text-sm">{artifact.title}</span>
          ) : version !== null ? (
            <span className="truncate text-muted-foreground text-xs">
              Updated <RelativeTime timestamp={version.createdAt} />
            </span>
          ) : null}
          {props.maker}
        </div>
        {actions}
        {/* The side panel has its own way to grow. */}
        {page ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Open full screen"
                  disabled={frames === null}
                  onClick={() => setExpanded(true)}
                />
              }
            >
              <FullscreenIcon />
            </TooltipTrigger>
            <TooltipPopup side="bottom">Open full screen</TooltipPopup>
          </Tooltip>
        ) : null}
      </ViewerBar>
      <div className={cn("relative min-h-0 flex-1", page && "border-border/60 border-t")}>
        {frames}
      </div>
      {expanded ? (
        <HtmlRenderDialog title={artifact.title} footer={askBar} onClose={() => setExpanded(false)}>
          <div className="relative size-full">{frames}</div>
        </HtmlRenderDialog>
      ) : (
        askBar
      )}
    </div>
  );
}

/** The artifact's page, where a new version takes over once it has loaded, not before. */
function ArtifactFrames({
  scroll,
  ...props
}: Omit<ArtifactFrameProps, "shown" | "onSettled" | "onScrolled"> & {
  readonly attachmentId: string;
}) {
  const { attachmentId } = props;
  const [shown, setShown] = useState(attachmentId);
  return (shown === attachmentId ? [shown] : [shown, attachmentId]).map((id) => (
    <ArtifactFrame
      {...props}
      scroll={scroll}
      key={id}
      attachmentId={id}
      shown={id === shown}
      onScrolled={(y) => {
        if (id === shown) scroll.current = y;
      }}
      onSettled={() => {
        if (id === attachmentId) setShown(id);
      }}
    />
  ));
}

interface ArtifactFrameProps {
  readonly artifactId: ArtifactId;
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly title: string;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly shown: boolean;
  readonly point: "off" | "picking" | "picked";
  readonly onPointReady: (attachmentId: string) => void;
  readonly onPointPick: (attachmentId: string, pick: ArtifactPointPick) => void;
  readonly scroll: RefObject<number>;
  readonly onScrolled: (y: number) => void;
  /** The page is up, or never will be. */
  readonly onSettled: () => void;
}

function ArtifactFrame(props: ArtifactFrameProps) {
  const { artifactId, attachmentId, environmentId, title } = props;
  // The frame keeps the first URL it loads, so later mints do not reload the page.
  const [src, setSrc] = useState<string | null>(null);
  const assetUrl = useLongLivedAssetUrl(src === null ? environmentId : null, {
    _tag: "attachment" as const,
    attachmentId,
    fileName: htmlRenderFileName(title),
    mimeType: "text/html",
    disposition: "inline" as const,
  });
  if (src === null && assetUrl._tag === "Success") setSrc(assetUrl.url);
  const failed = src === null && assetUrl._tag === "Failure";
  const onFailed = useEffectEvent(props.onSettled);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a URL that cannot be minted has no load event to end the wait
  useEffect(() => {
    if (failed) onFailed();
  }, [failed]);
  return (
    <div className={cn("absolute inset-0 flex", !props.shown && "invisible")}>
      {src !== null ? (
        <HtmlRenderDocument
          src={src}
          title={title}
          dataTarget={{ environmentId, artifactId, attachmentId }}
          threadRef={props.threadRef}
          className="block size-full"
          point={props.point}
          onPointReady={() => props.onPointReady(attachmentId)}
          onPointPick={(pick) => props.onPointPick(attachmentId, pick)}
          scroll={props.scroll}
          onScrolled={props.onScrolled}
          onLoad={props.onSettled}
        />
      ) : failed ? (
        <p className="m-auto text-muted-foreground text-xs">Unable to load {title}</p>
      ) : null}
    </div>
  );
}
