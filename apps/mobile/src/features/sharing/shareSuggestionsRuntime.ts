import type { EnvironmentId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { coalescedRun } from "../../lib/coalescedRun";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { shareSuggestions } from "../../native/shareSuggestions";
import { environmentCatalog } from "../../connection/catalog";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentProjects } from "../../state/projects";
import { environmentShell } from "../../state/shell";
import { threadOutboxManager } from "../../state/thread-outbox";
import { environmentThreadShells } from "../../state/threads";
import { exportedBotAvatarsAtom } from "../bots/botAvatarExport";
import { botRowsAtom } from "../shortcuts/appShortcutsRuntime";
import { planShareSuggestions, ShareSuggestionLog } from "./shareSuggestionPlan";

const LOG_NAME = "share-suggestions.json";
// Project shells change on every reply; donations only when you write or a bot changes.
const SYNC_DEBOUNCE_MS = 2_000;

const decodeLog = Schema.decodeUnknownOption(Schema.fromJsonString(ShareSuggestionLog));

async function logFile() {
  const { File, Paths } = await import("expo-file-system");
  return new File(Paths.document, LOG_NAME);
}

/** Notes when each bot was last written to, as its messages pass through the outbox. */
function createMessageWatch() {
  const messagedAt = new Map<string, number>();
  const seen = new Set<string>();
  const read = () => {
    let found = false;
    const queued = appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom);
    for (const message of Object.values(queued).flat()) {
      if (seen.has(message.messageId)) continue;
      seen.add(message.messageId);
      const { environmentId, threadId } = message;
      const projectId =
        message.creation?.projectId ??
        appAtomRegistry.get(environmentThreadShells.threadShellAtom({ environmentId, threadId }))
          ?.projectId;
      if (projectId === undefined) continue;
      messagedAt.set(scopedProjectKey(environmentId, projectId), Date.parse(message.createdAt));
      found = true;
    }
    return found;
  };
  return { messagedAt, read };
}

/** Keeps the bots iOS suggests in its share sheet current. App-lifetime; iOS only. */
export function installShareSuggestions(): () => void {
  const native = shareSuggestions;
  if (native === null) return () => {};
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let log: ShareSuggestionLog | null = null;
  const watch = createMessageWatch();

  const readLog = async (): Promise<ShareSuggestionLog> => {
    const file = await logFile();
    if (file.exists) {
      const saved = decodeLog(await file.text());
      if (Option.isSome(saved)) return saved.value;
    }
    // Donations from before this log, by notifications too, can't be told apart, so none stay.
    await native.removeAll();
    return {};
  };

  const sync = coalescedRun(async () => {
    const avatars = appAtomRegistry.get(exportedBotAvatarsAtom);
    if (disposed || avatars === null) return;
    log ??= await readLog();
    const catalog = appAtomRegistry.get(environmentCatalog.catalogValueAtom);
    const plan = planShareSuggestions({
      bots: appAtomRegistry.get(botRowsAtom),
      archivedBotKeys: new Set(
        appAtomRegistry
          .get(environmentProjects.projectsAtom)
          .filter((project) => project.archivedAt != null)
          .map((project) => scopedProjectKey(project.environmentId, project.id)),
      ),
      log,
      avatars: avatars.manifest,
      messagedAt: watch.messagedAt,
      pairedEnvironmentIds: catalog.isReady ? new Set(catalog.entries.keys()) : null,
      isLive: (environmentId: EnvironmentId) =>
        appAtomRegistry.get(environmentShell.stateValueAtom(environmentId)).status === "live",
    });
    if (plan.donate.length === 0 && plan.remove.length === 0) return;
    const next = { ...log };
    try {
      for (const id of plan.remove) {
        await native.remove(id);
        delete next[id];
      }
      for (const { id, avatarFileName, replaces, entry } of plan.donate) {
        if (replaces) await native.remove(id);
        await native.donate({
          id,
          name: entry.name,
          avatar: `${avatars.directoryUri.replace(/\/$/, "")}/${avatarFileName}`,
          sentAt: entry.sentAt,
        });
        next[id] = entry;
      }
    } finally {
      log = next;
      const file = await logFile();
      await file.write(JSON.stringify(next));
    }
  });

  const flush = () => {
    timer = null;
    void sync().catch((error: unknown) => {
      if (__DEV__) console.warn("[share-suggestions] could not update", error);
    });
  };
  const schedule = () => {
    if (disposed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, SYNC_DEBOUNCE_MS);
  };

  const unsubscribes = [
    appAtomRegistry.subscribe(botRowsAtom, schedule, { immediate: true }),
    appAtomRegistry.subscribe(environmentCatalog.catalogValueAtom, schedule),
    appAtomRegistry.subscribe(exportedBotAvatarsAtom, schedule),
    appAtomRegistry.subscribe(threadOutboxManager.queuedMessagesByThreadKeyAtom, () => {
      if (watch.read()) schedule();
    }),
  ];
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
