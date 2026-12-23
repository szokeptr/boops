import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  sharedContentResource,
  sharedContentRows,
  sharedMediaLabel,
  type SharedContentRow as MonthRow,
} from "@t3tools/client-runtime/state/shared-content";
import {
  type Artifact,
  EnvironmentId,
  ProjectId,
  type SharedContentItem,
  type SharedContentKind,
} from "@t3tools/contracts";
import { filePreviewKind } from "@t3tools/shared/filePreview";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { LegendList } from "@legendapp/list/react-native";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useState } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FilePreviewModal, type FilePreviewSource } from "../../components/FilePreviewModal";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { useNowMinuteMs } from "../../lib/clock";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useArtifacts } from "../../state/artifacts";
import { useProject } from "../../state/entities";
import { useSharedContent } from "../../state/sharedContent";
import { ArtifactCard } from "../artifacts/ArtifactGrid";
import { useWorkspaceSettledContentWidth } from "../layout/workspace-content-width";
import { SharedContentRow, type SharedItemAction, SharedItemMenu } from "./SharedContentRows";
import { isSharedMedia, isSharedRow, type SharedMediaItem, shareSharedItem } from "./sharedMedia";
import { SharedMediaThumbnail } from "./SharedMediaThumbnail";
import { SharedMediaViewer } from "./SharedMediaViewer";
import { useShowSharedMessage } from "./useShowSharedMessage";

type SharedContentTab = SharedContentKind | "artifact";

type SharedContentRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly projectId: string;
  readonly tab?: SharedContentTab;
}>;

const TABS: ReadonlyArray<{
  readonly value: SharedContentTab;
  readonly label: string;
  readonly empty: { readonly title: string; readonly detail: string };
}> = [
  {
    value: "media",
    label: "Media",
    empty: {
      title: "No photos or videos yet",
      detail: "Pictures and videos you send, and the ones the bot shows you, land here.",
    },
  },
  {
    value: "file",
    label: "Files",
    empty: {
      title: "No files yet",
      detail: "Documents you attach and files the bot hands you land here.",
    },
  },
  {
    value: "link",
    label: "Links",
    empty: {
      title: "No links yet",
      detail: "Links from your conversations land here, so you can find them again.",
    },
  },
  {
    value: "artifact",
    label: "Artifacts",
    empty: {
      title: "No artifacts yet",
      detail: "Ask for a page, like a budget or a plan, and it lands here.",
    },
  },
];

/** The back button beside the tabs, and the margins around both. */
const BAR_BUTTON_ROOM = 92;
const MAX_TABS_WIDTH = 400;
const TILE_GAP = 2;
const MIN_TILE = 118;
const MIN_ARTIFACT = 170;
/** Once the first month heading is out of view, a chip names the month instead. */
const MONTH_CHIP_AFTER = 48;

/** Everything shared with a bot, by kind and month. */
export function SharedContentRouteScreen(props: SharedContentRouteScreenProps) {
  const navigation = useNavigation();
  const { params } = props.route;
  const environmentId = EnvironmentId.make(params.environmentId);
  const projectId = ProjectId.make(params.projectId);
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const [tab, setTab] = useState<SharedContentTab>(params.tab ?? "media");
  const { width } = useWindowDimensions();
  // In the bar, so the kinds stay at hand however far the list has scrolled.
  const inBar = Platform.OS === "ios";
  const shared = {
    environmentId,
    projectId,
    botName: project?.title ?? "Bot",
    header: inBar ? null : (
      <View className="px-4 pt-1 pb-1">
        <SharedContentTabs tab={tab} onSelect={setTab} />
      </View>
    ),
  };
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={project === null ? "Shared" : `Shared with ${project.title}`}
        {...(navigation.canGoBack() ? { onBack: () => navigation.goBack() } : {})}
        {...(inBar
          ? {
              optionsVersion: [tab, width],
              options: {
                headerTitle: tabsTitle({
                  tab,
                  onSelect: setTab,
                  width: Math.min(width - BAR_BUTTON_ROOM, MAX_TABS_WIDTH),
                }),
              },
            }
          : {})}
      />
      <ScreenContent surface="screen">
        {tab === "artifact" ? (
          <SharedArtifacts {...shared} />
        ) : (
          <SharedItems
            key={tab}
            {...shared}
            kind={tab}
            workspaceRoot={project?.workspaceRoot ?? null}
          />
        )}
      </ScreenContent>
    </View>
  );
}

interface SharedContentTabsProps {
  readonly tab: SharedContentTab;
  readonly onSelect: (tab: SharedContentTab) => void;
}

function SharedContentTabs(props: SharedContentTabsProps) {
  return (
    <SegmentedControl options={TABS} selected={props.tab} onSelect={props.onSelect} role="tab" />
  );
}

/** The tabs as a navigation bar title, which sizes itself only from an explicit width. */
const tabsTitle = (props: SharedContentTabsProps & { readonly width: number }) => () => (
  <View style={{ width: props.width }}>
    <SharedContentTabs tab={props.tab} onSelect={props.onSelect} />
  </View>
);

interface SharedTabProps {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly botName: string;
  readonly header: React.ReactElement | null;
}

function SharedItems(
  props: SharedTabProps & {
    readonly kind: SharedContentKind;
    readonly workspaceRoot: string | null;
  },
) {
  const { environmentId, projectId, botName, kind } = props;
  const navigation = useNavigation();
  const list = useSharedContent({ environmentId, projectId, kind });
  const showMessage = useShowSharedMessage(environmentId);
  const [openMediaId, setOpenMediaId] = useState<string | null>(null);
  const [previewed, setPreviewed] = useState<FilePreviewSource | null>(null);
  const width = useContentWidth();
  const columns = Math.max(3, Math.floor(width / MIN_TILE));
  const tile = (width - TILE_GAP * (columns - 1)) / columns;

  const openFile = (item: SharedContentItem) => {
    const { body, threadId } = item;
    if (body.kind !== "file") return;
    if (body.source.type === "attachment") {
      navigation.navigate("ThreadAttachment", {
        environmentId: String(environmentId),
        threadId: String(threadId),
        attachmentId: body.source.attachmentId,
        name: body.name,
        mimeType: body.mimeType,
        sizeBytes: String(item.sizeBytes ?? 0),
      });
      return;
    }
    // What the app cannot show itself, such as a spreadsheet, goes to the system's viewer.
    const inHome =
      body.source.type === "path" &&
      filePreviewKind(body, { richDocuments: false }) !== "unsupported"
        ? workspaceRelativeFilePath(body.source.path, props.workspaceRoot)
        : null;
    if (inHome !== null && props.workspaceRoot !== null) {
      navigation.navigate("ThreadFile", {
        environmentId: String(environmentId),
        threadId: String(threadId),
        cwd: props.workspaceRoot,
        path: inHome.split("/"),
      });
      return;
    }
    const resource = sharedContentResource({ threadId, body });
    if (resource === null) return;
    setPreviewed({
      kind: "document",
      name: body.name,
      mimeType: body.mimeType || "application/octet-stream",
      environmentId,
      resource,
    });
  };
  const open = (item: SharedContentItem) => {
    if (item.body.kind === "media") setOpenMediaId(item.id);
    else if (item.body.kind === "link") void tryOpenExternalUrl(item.body.url, "markdown-link");
    else openFile(item);
  };
  const actionsFor = (item: SharedContentItem): ReadonlyArray<SharedItemAction> => {
    const { body } = item;
    return [
      {
        id: "show",
        title: "Show in conversation",
        image: "bubble.left",
        run: () => showMessage(item),
      },
      ...(body.kind !== "link"
        ? [
            {
              id: "share",
              title: "Save or share",
              image: "square.and.arrow.up",
              run: () => void shareSharedItem(environmentId, item),
            },
          ]
        : []),
      ...(body.kind === "link"
        ? [
            {
              id: "copy",
              title: "Copy link",
              image: "doc.on.doc",
              run: () => copyTextWithHaptic(body.url),
            },
          ]
        : []),
    ];
  };

  const media = list.items.filter(isSharedMedia);
  return (
    <>
      <MonthList
        items={list.items}
        columns={kind === "media" ? columns : 1}
        at={(item) => item.sharedAt}
        keyOf={(item) => item.id}
        estimatedRowSize={kind === "media" ? tile + TILE_GAP : 61}
        header={props.header}
        onEndReached={list.loadMore}
        renderRow={(items) =>
          kind === "media" ? (
            <View className="flex-row" style={{ gap: TILE_GAP, paddingBottom: TILE_GAP }}>
              {items.filter(isSharedMedia).map((item) => (
                <SharedItemMenu key={item.id} actions={actionsFor(item)}>
                  <MediaTile
                    environmentId={environmentId}
                    botName={botName}
                    item={item}
                    size={tile}
                    onOpen={() => open(item)}
                  />
                </SharedItemMenu>
              ))}
            </View>
          ) : (
            items
              .filter(isSharedRow)
              .map((item) => (
                <SharedContentRow
                  key={item.id}
                  item={item}
                  botName={botName}
                  actions={actionsFor(item)}
                  onOpen={() => open(item)}
                  onShowInConversation={() => showMessage(item)}
                />
              ))
          )
        }
        footer={
          list.items.length === 0 ? null : list.failed ? (
            <RetryFooter onRetry={list.retry} />
          ) : list.loadingMore ? (
            <View className="items-center py-6">
              <AppActivityIndicator />
            </View>
          ) : null
        }
        empty={
          list.failed ? (
            <EmptyState
              title="Could not load this"
              detail="Check that the bot's machine is online."
              actionLabel="Try again"
              onAction={list.retry}
              variant="plain"
            />
          ) : list.loaded ? (
            <NothingShared tab={kind} />
          ) : (
            <View className="items-center py-16">
              <AppActivityIndicator />
            </View>
          )
        }
      />
      {openMediaId === null ? null : (
        <SharedMediaViewer
          environmentId={environmentId}
          projectId={projectId}
          botName={botName}
          items={media}
          initialId={openMediaId}
          onShowInConversation={(item) => {
            setOpenMediaId(null);
            showMessage(item);
          }}
          onClose={() => setOpenMediaId(null)}
        />
      )}
      <FilePreviewModal source={previewed} onRequestClose={() => setPreviewed(null)} />
    </>
  );
}

function MediaTile(props: {
  readonly environmentId: EnvironmentId;
  readonly botName: string;
  readonly item: SharedMediaItem;
  readonly size: number;
  readonly onOpen: () => void;
}) {
  const { item } = props;
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={sharedMediaLabel(item, props.botName)}
      accessibilityHint="Touch and hold for more"
      onPress={props.onOpen}
      className="active:opacity-75"
      style={{ width: props.size, height: props.size }}
    >
      <SharedMediaThumbnail environmentId={props.environmentId} item={item} />
    </Pressable>
  );
}

function SharedArtifacts(props: SharedTabProps) {
  const { environmentId, projectId } = props;
  const navigation = useNavigation();
  const { artifacts, loaded, error } = useArtifacts(environmentId);
  const width = useContentWidth();
  const columns = Math.max(2, Math.floor((width - 12) / MIN_ARTIFACT));
  const own = artifacts
    .filter((artifact) => artifact.projectId === projectId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const open = (artifact: Artifact) =>
    navigation.dispatch(
      StackActions.push("Artifact", {
        environmentId: String(environmentId),
        projectId: String(projectId),
        artifactId: String(artifact.id),
      }),
    );
  return (
    <MonthList
      items={own}
      columns={columns}
      at={(artifact) => artifact.updatedAt}
      keyOf={(artifact) => String(artifact.id)}
      estimatedRowSize={190}
      header={props.header}
      renderRow={(row) => (
        <View className="flex-row px-1.5">
          {row.map((artifact) => (
            <View key={artifact.id} style={{ width: (width - 12) / columns }}>
              <ArtifactCard
                item={{ environmentId, artifact }}
                botName={null}
                onOpen={() => open(artifact)}
              />
            </View>
          ))}
        </View>
      )}
      empty={
        error !== null ? (
          <EmptyState title="Artifacts unavailable" detail={error} variant="plain" />
        ) : loaded ? (
          <NothingShared tab="artifact" />
        ) : null
      }
    />
  );
}

/** Rows under month headings, one list for every kind. */
function MonthList<Item>(props: {
  readonly items: ReadonlyArray<Item>;
  readonly columns: number;
  readonly at: (item: Item) => string;
  readonly keyOf: (item: Item) => string;
  readonly estimatedRowSize: number;
  readonly header: React.ReactElement | null;
  readonly footer?: React.ReactElement | null;
  readonly empty: React.ReactElement | null;
  readonly onEndReached?: () => void;
  readonly renderRow: (items: ReadonlyArray<Item>) => React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const now = new Date(useNowMinuteMs());
  const rows = sharedContentRows(props.items, {
    columns: props.columns,
    now,
    at: props.at,
    key: props.keyOf,
  });
  const months = monthOfEachRow(rows);
  // Rows the translucent bar covers are on screen, but the month to name is the one below it.
  const covered = Math.round(insets.top / props.estimatedRowSize);
  const [topRow, setTopRow] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const month = months[Math.min(topRow + covered, months.length - 1)];
  return (
    <>
      <LegendList
        key={props.columns}
        renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
        data={rows}
        keyExtractor={(row) => `${row.type}:${row.key}`}
        getItemType={(row) => row.type}
        renderItem={({ item: row }: { item: MonthRow<Item> }) =>
          row.type === "month" ? (
            <Text
              accessibilityRole="header"
              className="px-4 pt-5 pb-2 font-t3-bold text-[17px] text-foreground"
            >
              {row.title}
            </Text>
          ) : (
            <>{props.renderRow(row.items)}</>
          )
        }
        estimatedItemSize={props.estimatedRowSize}
        onViewableItemsChanged={({ viewableItems }) => {
          const first = Math.min(...viewableItems.map(({ index }) => index));
          if (Number.isFinite(first)) setTopRow(first);
        }}
        onScroll={(event) =>
          setScrolled(event.nativeEvent.contentOffset.y + insets.top > MONTH_CHIP_AFTER)
        }
        scrollEventThrottle={32}
        onEndReached={props.onEndReached}
        onEndReachedThreshold={1.5}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: 4, paddingBottom: Math.max(insets.bottom, 16) + 16 }}
        style={{ flex: 1 }}
        ListHeaderComponent={props.header ?? undefined}
        ListFooterComponent={props.footer ?? null}
        ListEmptyComponent={props.empty}
      />
      {scrolled && month !== undefined ? (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(140)}
          className="absolute inset-x-0 items-center"
          style={{ top: insets.top + 8 }}
        >
          <View className="rounded-full bg-black/55 px-3 py-1">
            <Text className="font-t3-bold text-[13px] text-white">{month}</Text>
          </View>
        </Animated.View>
      ) : null}
    </>
  );
}

function monthOfEachRow<Item>(rows: ReadonlyArray<MonthRow<Item>>): ReadonlyArray<string> {
  let title = "";
  return rows.map((row) => {
    if (row.type === "month") title = row.title;
    return title;
  });
}

function useContentWidth(): number {
  const window = useWindowDimensions();
  // A workspace pane knows its width in the render that resizes it.
  return useWorkspaceSettledContentWidth() ?? window.width;
}

function RetryFooter(props: { readonly onRetry: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onRetry}
      className="min-h-11 items-center justify-center py-4 active:opacity-60"
    >
      <Text className="font-t3-medium text-[15px] text-foreground-muted">
        Could not load more. Try again
      </Text>
    </Pressable>
  );
}

function NothingShared(props: { readonly tab: SharedContentTab }) {
  const { empty } = TABS.find((tab) => tab.value === props.tab)!;
  return (
    <View className="pt-16">
      <EmptyState title={empty.title} detail={empty.detail} variant="plain" />
    </View>
  );
}
