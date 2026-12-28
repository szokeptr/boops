import * as Dialog from "../../components/ui/Dialog";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { EnvironmentId, PROVIDER_SEND_TURN_MAX_FILE_BYTES } from "@t3tools/contracts";
import * as Linking from "expo-linking";
import {
  clearSharedPayloads,
  getResolvedSharedPayloadsAsync,
  getSharedPayloads,
  type ResolvedSharePayload,
  type SharePayload,
} from "expo-sharing";
import * as Option from "effect/Option";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { CommonActions } from "@react-navigation/native";

import {
  buildIncomingShareDraft,
  decodeIncomingShareRecipient,
  isShareFileUriUnderOwnedRoots,
  selectIncomingShareAttachmentsForServer,
  type IncomingShareDestination,
  type IncomingShareDraft,
  type IncomingShareRecipient,
} from "./incoming-share-model";
import { planIncomingShareDelivery } from "./incomingShareDelivery";
import { createIncomingSharePayloadReader } from "./incoming-share-native";
import { IncomingShareInbox } from "./incoming-share-inbox";
import { persistComposerAttachmentFile } from "../../lib/composerImages";
import { subscribeAppActive } from "../../lib/appState";
import { coalescedRun } from "../../lib/coalescedRun";
import { rootNavigationRef } from "../../lib/rootNavigation";
import { selectWorkspaceDetail } from "../workspace/workspace-detail-selection";
import { isDraftThreadRoute } from "../threads/thread-route-state";
import { makeIncomingShareImports } from "../threads/incomingShareImport";
import { liveNewTaskFlowKeys } from "../threads/new-task-flow-state";
import { appAtomRegistry } from "../../state/atom-registry";
import { serverEnvironment } from "../../state/server";
import { environmentPresentations } from "../../state/presentation";
import { environmentShell, shellCachesReadAtom } from "../../state/shell";
import { enqueueThreadOutboxMessage } from "../../state/thread-outbox";
import { clearSharedRecipient, sharedRecipient } from "../../native/shareSuggestions";
import { resolveBotDelivery } from "../shortcuts/botMessageIntents";
import { botDeliveryState } from "../shortcuts/botMessageIntentsRuntime";
import {
  getComposerDraftSnapshot,
  mergeComposerDraftContent,
  scheduleUnusedComposerAttachmentCleanup,
  undoComposerDraftMerge,
} from "../../state/use-composer-drafts";
import {
  EMPTY_INCOMING_SHARE_PRESENTATION_STATE,
  transitionIncomingSharePresentation,
} from "./incoming-share-presentation";
import {
  loadIncomingShareDrafts,
  removeIncomingShareDraft,
  writeIncomingShareDraft,
} from "./incoming-share-storage";

function receiveSharingEnabled(): boolean {
  if (Platform.OS === "android") {
    return true;
  }
  if (Platform.OS !== "ios") {
    return false;
  }
  return Constants.expoConfig?.extra?.iosPersonalTeamBuild !== true;
}

const getIncomingSharePayloads = createIncomingSharePayloadReader({
  platform: Platform.OS,
  readPayloads: getSharedPayloads,
});

async function resolvedPayloadsForFiles(): Promise<ReadonlyArray<ResolvedSharePayload>> {
  try {
    return await getResolvedSharedPayloadsAsync();
  } catch (error) {
    // Raw iOS copied file URLs remain usable; Android's File API can read content URIs when resolution fails.
    console.warn("[incoming-share] could not resolve shared file metadata", error);
    return [];
  }
}

async function incomingShareIdForPayloads(
  payloads: ReadonlyArray<SharePayload>,
  recipient: IncomingShareRecipient | null,
): Promise<string> {
  const items = payloads.map((payload) => ({
    shareType: payload.shareType,
    mimeType: payload.mimeType ?? null,
    value: payload.value,
  }));
  const fingerprint = JSON.stringify(recipient === null ? items : [recipient.id, items]);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, fingerprint);
  return `share-${digest}`;
}

async function readBase64(uri: string): Promise<string> {
  const { File } = await import("expo-file-system");
  return new File(uri).base64();
}

async function readFileSize(uri: string): Promise<number | null> {
  const { File } = await import("expo-file-system");
  return new File(uri).size ?? null;
}

async function removeOwnedFile(uri: string): Promise<void> {
  if (!uri.startsWith("file:")) {
    return;
  }
  try {
    const { File, Paths } = await import("expo-file-system");
    // Delete only app-owned files; iOS open-in-place shares can reference the sender's original.
    const ownedRootUris = [
      Paths.document.uri,
      Paths.cache.uri,
      ...Object.values(Paths.appleSharedContainers ?? {}).map((directory) => directory.uri),
    ];
    if (!isShareFileUriUnderOwnedRoots(uri, ownedRootUris)) {
      return;
    }
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    console.warn("[incoming-share] could not remove temporary shared file", error);
  }
}

async function removeReplayedPayloadFiles(payloads: ReadonlyArray<SharePayload>): Promise<void> {
  const uris = new Set<string>();
  for (const payload of payloads) {
    if (["image", "file", "audio", "video"].includes(payload.shareType)) {
      uris.add(payload.value);
    }
  }
  if (uris.size === 0) {
    return;
  }
  const resolvedPayloads = payloads.some((payload) =>
    ["file", "audio", "video"].includes(payload.shareType),
  )
    ? []
    : await resolvedPayloadsForFiles();
  for (const payload of resolvedPayloads) {
    if (["image", "file", "audio", "video"].includes(payload.shareType) && payload.contentUri) {
      uris.add(payload.contentUri);
    }
  }
  await Promise.all([...uris].map(removeOwnedFile));
}

// Share the queue across remounts so lifecycle notifications cannot ingest one handoff twice.
const incomingShareInbox = new IncomingShareInbox({
  loadDrafts: loadIncomingShareDrafts,
  writeDraft: writeIncomingShareDraft,
  removeDraft: removeIncomingShareDraft,
  getPayloads: getIncomingSharePayloads,
  getRecipient: () => {
    const raw = sharedRecipient();
    return raw === null ? null : Option.getOrNull(decodeIncomingShareRecipient(raw));
  },
  clearPayloads: () => {
    clearSharedPayloads();
    clearSharedRecipient();
  },
  buildDraft: async ({ payloads, recipient, id, createdAt }) => {
    const cleanupUris = new Set<string>();
    const persistedUris = new Set<string>();
    const hasGenericFilePayload = payloads.some((payload) =>
      ["file", "audio", "video"].includes(payload.shareType),
    );
    const resolvedPayloads =
      !hasGenericFilePayload && payloads.some((payload) => payload.shareType === "image")
        ? await resolvedPayloadsForFiles()
        : [];
    const draft = await buildIncomingShareDraft({
      payloads,
      recipient,
      resolvedPayloads,
      fileReader: {
        readBase64,
        persistFile: async (uri, name) => {
          const persistedUri = await persistComposerAttachmentFile(
            uri,
            name,
            PROVIDER_SEND_TURN_MAX_FILE_BYTES,
          );
          persistedUris.add(persistedUri);
          return persistedUri;
        },
        readSize: readFileSize,
        removeOwnedFile: (uri) => {
          cleanupUris.add(uri);
        },
      },
      id,
      createdAt,
    });
    return {
      draft,
      cleanup: async () => {
        await Promise.all([...cleanupUris].map(removeOwnedFile));
      },
      rollback: async () => {
        await Promise.all([...persistedUris].map(removeOwnedFile));
      },
    };
  },
  cleanupReplayedPayloads: removeReplayedPayloadFiles,
  idForPayloads: incomingShareIdForPayloads,
  now: () => new Date().toISOString(),
  onClearError: (error) => {
    console.warn("[incoming-share] could not acknowledge native payload", error);
  },
  onCleanupError: (error) => {
    console.warn("[incoming-share] could not remove temporary shared file", error);
  },
});

interface IncomingShareSnapshot {
  readonly drafts: ReadonlyArray<IncomingShareDraft>;
  readonly isLoading: boolean;
}

let snapshot: IncomingShareSnapshot = { drafts: [], isLoading: true };
const snapshotListeners = new Set<() => void>();
let presentation = EMPTY_INCOMING_SHARE_PRESENTATION_STATE;

function publish(drafts: ReadonlyArray<IncomingShareDraft>) {
  snapshot = { drafts, isLoading: false };
  for (const listener of snapshotListeners) listener();
  presentPendingIncomingShare();
  void deliverAddressedShares();
}

/** The latest share no bot was picked for, which the app asks about. */
function pendingIncomingShare(): IncomingShareDraft | null {
  return snapshot.drafts.find((draft) => draft.recipient === undefined) ?? null;
}

function subscribeIncomingShares(onChange: () => void) {
  snapshotListeners.add(onChange);
  return () => {
    snapshotListeners.delete(onChange);
  };
}

function getIncomingShareSnapshot() {
  return snapshot;
}

function reportRefreshFailure(cause: unknown) {
  console.warn(
    "[incoming-share] refresh failed",
    cause,
    cause instanceof Error ? cause.cause : null,
  );
  const error = cause instanceof Error ? cause : new Error("Could not import shared content.");
  Dialog.alert("Could not import shared content", error.message, [
    { text: "Dismiss", style: "cancel" },
    { text: "Retry", onPress: () => void refreshIncomingShares() },
  ]);
}

// A resume while a refresh runs may carry a native handoff that refresh already
// passed, so it queues one more refresh instead of joining the running one.
const refreshIncomingShares = coalescedRun(async () => {
  const enabled = receiveSharingEnabled();
  try {
    publish(await incomingShareInbox.refresh({ ingestNative: enabled }));
  } catch (cause) {
    const persisted = await incomingShareInbox.refresh({ ingestNative: false }).catch(() => null);
    publish(persisted ?? snapshot.drafts);
    reportRefreshFailure(cause);
  }
});

/**
 * Opens the oldest pending share as a new-task draft unless the user already
 * dismissed it. Runs whenever the inbox or the root navigation state changes.
 */
export function presentPendingIncomingShare(): void {
  if (!rootNavigationRef.isReady()) return;
  const state = rootNavigationRef.getRootState();
  if (!state) return;
  const transition = transitionIncomingSharePresentation(presentation, {
    isShareSheetPresented: isDraftThreadRoute(state.routes[state.index]),
    pendingShareId: pendingIncomingShare()?.id ?? null,
  });
  presentation = transition.state;
  if (!transition.shareIdToPresent) return;
  rootNavigationRef.dispatch(
    selectWorkspaceDetail({
      name: "Thread",
      params: { draft: { incomingShareId: transition.shareIdToPresent } },
    }),
  );
}

let navigateToPath: (href: string) => void = () => {};

function openConversation(environmentId: string, threadId: string) {
  navigateToPath(`/threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`);
}

// Past a usual reconnect; an offline machine never gets there.
const LIVE_SHELL_WAIT_MS = 4_000;

/** Resolves once the machine's own list of bots replaces the cached one, or it looks offline. */
function liveShellOrTimeout(environmentId: EnvironmentId): Promise<void> {
  const statusAtom = environmentShell.statusAtom(environmentId);
  const presentationAtom = environmentPresentations.presentationAtom(environmentId);
  return new Promise((resolve) => {
    const timer = setTimeout(finish, LIVE_SHELL_WAIT_MS);
    const unsubscribes = [
      appAtomRegistry.subscribe(statusAtom, check),
      appAtomRegistry.subscribe(presentationAtom, check),
    ];
    function finish() {
      clearTimeout(timer);
      for (const unsubscribe of unsubscribes) unsubscribe();
      resolve();
    }
    function check() {
      const phase = appAtomRegistry.get(presentationAtom)?.connection.phase;
      const isOffline = phase === "offline" || phase === "error";
      if (isOffline || appAtomRegistry.get(statusAtom) === "live") finish();
    }
    check();
  });
}

/**
 * Sends the shares a bot was picked for in the share sheet and opens its conversation. Waits for
 * the cached shells, so a cold start knows the bots, then for the machine to confirm the bot is
 * still there: the outbox drops messages to a deleted conversation without a word.
 */
const deliverAddressedShares = coalescedRun(async () => {
  if (!appAtomRegistry.get(shellCachesReadAtom)) return;
  for (const share of snapshot.drafts) {
    const { recipient } = share;
    if (recipient === undefined) continue;
    const cached = resolveBotDelivery(recipient, recipient.botName, botDeliveryState());
    if (cached !== null) {
      openConversation(cached.environmentId, cached.threadId);
      await liveShellOrTimeout(cached.environmentId);
    }
    const delivery = planIncomingShareDelivery(
      { ...share, recipient },
      {
        ...botDeliveryState(),
        maxFileBytes: (environmentId) => {
          const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
          return config === null
            ? undefined
            : (config.environment.capabilities.fileAttachments?.maxUploadBytes ?? null);
        },
      },
    );
    try {
      if (delivery._tag === "ask") {
        publish(await incomingShareInbox.dropRecipient(share.id));
        if (delivery.reason === "bot-gone") {
          Dialog.alert(
            `${recipient.botName} is no longer here`,
            "Pick another bot to send this to.",
          );
        }
        continue;
      }
      await enqueueThreadOutboxMessage(delivery.message);
    } catch (error) {
      Dialog.alert(
        "Message not sent",
        error instanceof Error ? error.message : "Boops could not save the message.",
      );
      return;
    }
    // Queued for good now. A share this fails to remove keeps its message id, so it sends once.
    await consumeShare(share.id).catch((error: unknown) =>
      console.warn("[incoming-share] could not remove a sent share", error),
    );
    if (delivery.notice !== null) Dialog.alert("Waiting to send", delivery.notice);
    if (delivery.warnings.length > 0) {
      Dialog.alert("Some shared content was skipped", delivery.warnings.join("\n"));
    }
  }
});

/** App-lifetime: loads the inbox and re-ingests native handoffs on every resume. */
export function startIncomingShareInbox(navigate: (href: string) => void): () => void {
  navigateToPath = navigate;
  void refreshIncomingShares();
  if (!receiveSharingEnabled()) return () => {};
  const unsubscribes = [
    subscribeAppActive(() => void refreshIncomingShares()),
    appAtomRegistry.subscribe(shellCachesReadAtom, () => void deliverAddressedShares()),
  ];
  // Sharing from Boops itself, or beside it in Split View, never makes the app active again.
  const links = Linking.addEventListener("url", ({ url }) => {
    if (url.includes("://expo-sharing")) void refreshIncomingShares();
  });
  return () => {
    links.remove();
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

async function consumeShare(shareId: string) {
  publish(await incomingShareInbox.consume(shareId));
}

async function reserveShare(shareId: string, destination: IncomingShareDestination) {
  publish(await incomingShareInbox.reserve(shareId, destination));
}

async function releaseShareReservation(
  shareId: string,
  expectedDestination: IncomingShareDestination,
) {
  publish(await incomingShareInbox.releaseReservation(shareId, expectedDestination));
}

/** Moves shares into new-task drafts; see makeIncomingShareImports. */
export const incomingShareImports = makeIncomingShareImports({
  registry: appAtomRegistry,
  getShare: (shareId) => snapshot.drafts.find((draft) => draft.id === shareId) ?? null,
  reserve: reserveShare,
  release: releaseShareReservation,
  consume: consumeShare,
  readDraft: getComposerDraftSnapshot,
  undoMerge: undoComposerDraftMerge,
  mergeIntoDraft: mergeComposerDraftContent,
  selectAttachments: (share, environmentId) =>
    selectIncomingShareAttachmentsForServer({
      attachments: share.attachments,
      serverConfig: appAtomRegistry.get(
        serverEnvironment.configValueAtom(EnvironmentId.make(environmentId)),
      ),
    }),
  releaseUnusedAttachments: scheduleUnusedComposerAttachmentCleanup,
  onWarnings: (warnings) => {
    Dialog.alert("Some shared content was skipped", warnings.join("\n"));
  },
  onImportFailure: (target, error) => {
    Dialog.alert(
      "Could not import shared content",
      error instanceof Error ? error.message : "The shared content could not be saved.",
      [
        {
          text: "Cancel import",
          style: "cancel",
          onPress: () => void incomingShareImports.cancel(target),
        },
        { text: "Retry", onPress: () => incomingShareImports.retry(target) },
      ],
      { cancelable: false },
    );
  },
  onCancelFailure: (target, error) => {
    Dialog.alert(
      "Could not cancel import",
      error instanceof Error ? error.message : "The shared content could not be restored safely.",
      [
        { text: "Retry import", onPress: () => incomingShareImports.retry(target) },
        { text: "Retry cancel", onPress: () => void incomingShareImports.cancel(target) },
      ],
      { cancelable: false },
    );
  },
  leave: (target) => {
    rootNavigationRef.dispatch({
      ...CommonActions.goBack(),
      source: target.routeKey,
      target: rootNavigationRef.getRootState()?.key,
    });
  },
});

/** Abandons the share imports of draft routes that left the stack. */
export function pruneIncomingShareImports(state: Parameters<typeof liveNewTaskFlowKeys>[0]) {
  void incomingShareImports.prune(liveNewTaskFlowKeys(state));
}

export function useIncomingShare() {
  const { drafts, isLoading } = useSyncExternalStore(
    subscribeIncomingShares,
    getIncomingShareSnapshot,
  );
  return {
    pendingShare: pendingIncomingShare(),
    isLoading,
    getShare: (shareId: string) => drafts.find((draft) => draft.id === shareId) ?? null,
    releaseShareReservation,
  };
}
