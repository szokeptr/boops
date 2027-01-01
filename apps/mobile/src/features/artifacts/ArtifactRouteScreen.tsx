import { type ArtifactId, type ArtifactShareVisibility, EnvironmentId } from "@t3tools/contracts";
import { artifactVersionOnScreen } from "@t3tools/shared/artifactAsk";
import type { ArtifactPointPick } from "@t3tools/shared/artifactPoint";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useRef, useState } from "react";
import { Platform, Share, type TextInputInstance, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar, type AppBarAction, type AppBarMenu } from "../../components/ui/AppBar";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { linkedThreadStep } from "../../lib/android-workspace-navigation";
import {
  useArtifacts,
  useDeleteArtifact,
  useOpenSharedArtifact,
  useSetArtifactPinned,
  useSetArtifactSharing,
} from "../../state/artifacts";
import { HtmlRenderPage } from "../threads/HtmlRenderWebView";
import { Toolbar } from "../../components/ui/Toolbar";
import { ArtifactAskBar, useArtifactAskTarget, useArtifactKeyboardInset } from "./ArtifactAskBar";

type ArtifactRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly projectId: string;
  readonly artifactId: string;
  /** The version to open first; the latest when absent. */
  readonly version?: string;
}>;

/** The artifact's page, where a new version takes over once it has loaded, not before. */
function ArtifactPages(props: {
  readonly artifactId: ArtifactId;
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly title: string;
  readonly pointing: boolean;
  readonly picked: boolean;
  /** Room the keyboard takes, so all of the page can still be scrolled to. */
  readonly keyboardInset: number;
  readonly onPointReady: (attachmentId: string, ready: boolean) => void;
  readonly onPointPick: (attachmentId: string, pick: ArtifactPointPick) => void;
}) {
  const { attachmentId } = props;
  const [shown, setShown] = useState(attachmentId);
  const scroll = useRef(0);
  const pages = shown === attachmentId ? [shown] : [shown, attachmentId];
  return (
    // Its own stacking context: the pages' order must not lift them over the bar on the keyboard.
    <View className="flex-1" style={{ zIndex: 0, marginBottom: props.keyboardInset }}>
      {pages.map((id) => (
        <View
          key={id}
          className="absolute inset-0"
          // Behind the page it replaces, where WebKit still loads and lays it out.
          style={{ zIndex: id === shown ? 1 : 0 }}
        >
          <HtmlRenderPage
            artifactId={props.artifactId}
            environmentId={props.environmentId}
            attachmentId={id}
            title={props.title}
            nested={false}
            onSettled={() => {
              if (id === attachmentId) setShown(id);
            }}
            point={{
              mode: props.pointing && id === attachmentId,
              picked: props.picked,
              onReady: (ready) => props.onPointReady(id, ready),
              onPick: (pick) => props.onPointPick(id, pick),
              scroll,
              onScrolled: (y) => {
                if (id === shown) scroll.current = y;
              },
            }}
          />
        </View>
      ))}
    </View>
  );
}

/** One artifact, full screen, at a version the viewer picks. */
export function ArtifactRouteScreen(props: ArtifactRouteScreenProps) {
  const navigation = useNavigation();
  const params = props.route.params;
  const environmentId = EnvironmentId.make(params.environmentId);
  const { artifacts, loaded } = useArtifacts(environmentId);
  const artifact = artifacts.find((candidate) => candidate.id === params.artifactId) ?? null;
  const remove = useDeleteArtifact(environmentId);
  const setPinned = useSetArtifactPinned(environmentId);
  const setSharing = useSetArtifactSharing(environmentId);
  const openShared = useOpenSharedArtifact(environmentId);
  const [picked, setPicked] = useState<number | null>(
    params.version === undefined ? null : Number.parseInt(params.version, 10) || null,
  );
  const [deleting, setDeleting] = useState(false);
  // The newest version when the reader last asked for a change, whose answer ends an earlier pick.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  // Attachments whose page has its picker installed; a new version loads while the old one shows.
  const [pointReady, setPointReady] = useState<string | null>(null);
  const [pointMode, setPointMode] = useState(false);
  const [pointPick, setPointPick] = useState<{
    /** The version it was made on, by its page. */
    readonly on: string;
    readonly version: number;
    readonly pick: ArtifactPointPick;
  } | null>(null);
  const askInput = useRef<TextInputInstance>(null);
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const versions = artifact?.versions ?? [];
  const latest = versions.at(-1);
  // Opened at what was the newest version, so it goes on following it.
  if (latest !== undefined && picked === latest.version) setPicked(null);
  const shown = artifactVersionOnScreen(versions, picked, askedAt) ?? undefined;
  const keyboardInset = useArtifactKeyboardInset();
  const askTarget = useArtifactAskTarget(environmentId, artifact?.projectId ?? null);
  const canPoint = askTarget !== null && shown !== undefined && pointReady === shown.attachmentId;
  const pointing = canPoint && pointMode;

  const openConversation = () => {
    const state = navigation.getState();
    if (askTarget === null || state === undefined) return;
    const target = {
      environmentId: String(askTarget.environmentId),
      threadId: String(askTarget.threadId),
    };
    // The artifact covers the screen, so the conversation takes its place instead of sliding under it.
    if (linkedThreadStep(state, target) === "pop") goBack();
    else navigation.dispatch(StackActions.replace("Thread", target));
  };

  const confirmDelete = () => {
    if (artifact === null || remove === null) return;
    Dialog.confirm({
      title: `Delete “${artifact.title}”?`,
      message: "This deletes all versions, saved data and refresh routines. This can’t be undone.",
      confirmText: "Delete",
      destructive: true,
      onConfirm: () => {
        setDeleting(true);
        void remove({ environmentId, input: { artifactId: artifact.id } }).then((result) => {
          setDeleting(false);
          if (result._tag === "Success") goBack();
        });
      },
    });
  };

  const share = artifact?.share ?? null;
  const shareMenu: AppBarMenu | null =
    artifact === null || setSharing === null
      ? null
      : {
          title: "Share",
          icon:
            share === null
              ? "square.and.arrow.up"
              : share.visibility === "public"
                ? "globe"
                : { ios: "lock", android: "lock" },
          items: [
            {
              id: "visibility",
              title: "Who can open the link",
              inline: true,
              items: (
                [
                  [null, "Not shared"],
                  ["private", "Only you"],
                  ["public", "Anyone with the link"],
                ] as const satisfies ReadonlyArray<
                  readonly [ArtifactShareVisibility | null, string]
                >
              ).map(([visibility, title]) => ({
                id: visibility ?? "off",
                title,
                selected: (share?.visibility ?? null) === visibility,
                onPress: () =>
                  void setSharing({
                    environmentId,
                    input: { artifactId: artifact.id, visibility },
                  }),
              })),
            },
            ...(share === null
              ? []
              : [
                  {
                    id: "link",
                    inline: true,
                    items: [
                      {
                        id: "share-link",
                        title: "Share Link…",
                        icon: "square.and.arrow.up",
                        onPress: () => void Share.share({ message: share.url }),
                      },
                      ...(openShared === null
                        ? []
                        : [
                            {
                              id: "open-browser",
                              title: Platform.OS === "ios" ? "Open in Safari" : "Open in Browser",
                              subtitle: "Signs in that browser; add it to the Home Screen",
                              icon: "safari",
                              onPress: () =>
                                void openShared({
                                  environmentId,
                                  input: { artifactId: artifact.id },
                                }).then((result) => {
                                  if (result._tag === "Success") {
                                    void tryOpenExternalUrl(result.value.url, "html-render");
                                  }
                                }),
                            },
                          ]),
                    ],
                  },
                ]),
          ],
        };
  const menus: AppBarMenu[] = [
    ...(shareMenu === null ? [] : [shareMenu]),
    ...(versions.length > 1 && shown !== undefined
      ? [
          {
            title: "Version",
            icon: "clock",
            items: [...versions].reverse().map((candidate) => ({
              id: String(candidate.version),
              title:
                candidate === latest
                  ? `Version ${candidate.version} (latest)`
                  : `Version ${candidate.version}`,
              selected: candidate === shown,
              onPress: () => {
                setPicked(candidate.version);
                setAskedAt(null);
              },
            })),
          } satisfies AppBarMenu,
        ]
      : []),
  ];
  const pinned = artifact?.pinnedAt != null;
  const actions: AppBarAction[] = [
    ...(artifact !== null && setPinned !== null
      ? ([
          {
            accessibilityLabel: pinned ? "Unpin from menu" : "Pin to menu",
            icon: pinned ? "pin.slash" : "pin",
            selected: pinned,
            onPress: () =>
              void setPinned({
                environmentId,
                input: { artifactId: artifact.id, pinned: !pinned },
              }),
          },
        ] satisfies AppBarAction[])
      : []),
    ...(artifact !== null && remove !== null
      ? ([
          {
            accessibilityLabel: "Delete artifact",
            icon: "trash",
            destructive: true,
            loading: deleting,
            disabled: deleting,
            onPress: confirmDelete,
          },
        ] satisfies AppBarAction[])
      : []),
  ];

  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={artifact?.title ?? "Artifact"}
        subtitle={shown === undefined ? null : `Version ${shown.version}`}
        menus={menus}
        actions={actions}
        onBack={Platform.OS === "android" ? goBack : undefined}
      />
      {Platform.OS === "ios" ? (
        // A sheet over whatever opened it, like a browser view: closing returns there.
        <Toolbar placement="left">
          <Toolbar.Button
            identifier="artifact-close"
            accessibilityLabel="Close"
            icon="xmark"
            onPress={goBack}
          />
        </Toolbar>
      ) : null}
      {artifact === null || shown === undefined ? (
        loaded ? (
          <View className="flex-1 items-center justify-center">
            <EmptyState
              title="Artifact not found"
              detail="It may have been deleted, or its machine is offline."
              variant="plain"
            />
          </View>
        ) : (
          <View className="flex-1 items-center justify-center">
            <AppActivityIndicator />
          </View>
        )
      ) : (
        <ArtifactPages
          artifactId={artifact.id}
          environmentId={environmentId}
          attachmentId={shown.attachmentId}
          title={artifact.title}
          pointing={pointing}
          // The page shows the pick only where it was made; the message keeps it through a new version.
          picked={pointPick?.on === shown.attachmentId}
          keyboardInset={keyboardInset}
          onPointReady={(attachmentId, ready) =>
            setPointReady((current) =>
              ready ? attachmentId : current === attachmentId ? null : current,
            )
          }
          onPointPick={(on, next) => {
            setPointPick({ on, version: shown.version, pick: next });
            askInput.current?.focus();
          }}
        />
      )}
      {artifact !== null && shown !== undefined && askTarget !== null ? (
        <ArtifactAskBar
          target={askTarget}
          artifact={{
            artifactId: artifact.id,
            title: artifact.title,
            version: pointPick?.version ?? shown.version,
          }}
          canPoint={canPoint}
          pointing={pointing}
          onPointingChange={(next) => {
            setPointMode(next);
            setPointPick(null);
          }}
          pick={pointPick?.pick ?? null}
          onClearPick={() => setPointPick(null)}
          onSent={() => {
            setPointMode(false);
            setPointPick(null);
            setAskedAt(latest?.version ?? null);
          }}
          onOpenConversation={openConversation}
          inputRef={askInput}
        />
      ) : null}
    </View>
  );
}
