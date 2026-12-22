import {
  type BotConversationTab,
  type BotRow,
  type BotThreadRow,
  deriveBotActivity,
  deriveBotConversations,
} from "@t3tools/client-runtime/state/bot-list";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { Artifact, ArtifactId, ThreadId } from "@t3tools/contracts";
import { useLocation, useParams } from "@tanstack/react-router";

import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { useBotRows } from "../../hooks/useBotRows";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useAllEnvironmentArtifacts, useArtifacts } from "../../state/artifacts";
import { useChatThreadIds } from "../../state/chatChannels";
import { useProject, useProjects, useQuietThreadShells } from "../../state/entities";
import { useHomeFeed } from "../../state/homeFeed";
import { useProgress } from "../../state/progress";
import { useUiStateStore } from "../../uiStateStore";
import { compareArtifacts } from "../artifacts/artifactThumbnails";
import { useActiveBotKey } from "./useBotRoster";
import { homeFeedCardAnchor } from "../homeFeed/useChecklistTicks";
import { homeWaitingBots } from "../homeFeed/useHomeBriefing";

/** What the window shows, and whose it is. */
export interface OpenPlace {
  readonly page:
    | "home"
    | "artifacts"
    | "artifact"
    | "conversation"
    | "new-conversation"
    | "activity"
    | "settings"
    | "other";
  /** The bot it belongs to: on an artifact's page the one that made it. */
  readonly botKey: string | null;
  readonly threadId: ThreadId | null;
  readonly artifactId: ArtifactId | null;
}

export function useOpenPlace(): OpenPlace {
  const pathname = useLocation({ select: (location) => location.pathname });
  const params = useParams({ strict: false });
  const botKey = useActiveBotKey();
  const environments = useAllEnvironmentArtifacts();
  const projects = useProjects();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const none = { threadId: null, artifactId: null };
  if (pathname === "/") return { page: "home", botKey: null, ...none };
  if (params.artifactId !== undefined) {
    const made = environments
      .find((environment) => environment.environmentId === params.environmentId)
      ?.artifacts.find((artifact) => artifact.id === params.artifactId);
    return {
      page: "artifact",
      botKey: made ? `${params.environmentId}:${made.projectId}` : null,
      threadId: null,
      artifactId: params.artifactId as ArtifactId,
    };
  }
  if (pathname.startsWith("/artifacts")) return { page: "artifacts", botKey: null, ...none };
  if (params.projectKey !== undefined) {
    const project = projects.find(
      (candidate) => deriveLogicalProjectKeyFromSettings(candidate, grouping) === params.projectKey,
    );
    return {
      page: "settings",
      botKey: project ? `${project.environmentId}:${project.id}` : null,
      ...none,
    };
  }
  if (params.draftId !== undefined) return { page: "new-conversation", botKey, ...none };
  if (params.projectId !== undefined) return { page: "activity", botKey, ...none };
  if (params.threadId !== undefined) {
    return {
      page: "conversation",
      botKey,
      threadId: params.threadId as ThreadId,
      artifactId: null,
    };
  }
  return { page: "other", botKey, ...none };
}

/** Everything one bot has: its conversations, what it made, and what it did on its own. */
export interface BotPlaces {
  readonly main: BotConversationTab | null;
  /** The conversations beside the main one, oldest first. */
  readonly side: ReadonlyArray<BotConversationTab>;
  readonly artifacts: ReadonlyArray<Artifact>;
  readonly activity: ReadonlyArray<BotThreadRow>;
}

const NO_PLACES: BotPlaces = { main: null, side: [], artifacts: [], activity: [] };

export function useBotPlaces(row: BotRow, openThreadId: ThreadId | null): BotPlaces {
  const project = useProject({ environmentId: row.environmentId, projectId: row.projectId });
  const threads = useQuietThreadShells();
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const chatThreadIds = useChatThreadIds(row.environmentId);
  const { artifacts } = useArtifacts(row.environmentId);
  if (project === null) return NO_PLACES;
  const conversations = deriveBotConversations({
    project,
    threads,
    localLastVisitedAt,
    chatThreadIds,
    openThreadId,
  });
  return {
    main: conversations.find((conversation) => conversation.main) ?? null,
    side: conversations.filter((conversation) => !conversation.main),
    artifacts: artifacts
      .filter((artifact) => artifact.projectId === row.projectId)
      .toSorted(compareArtifacts),
    activity: deriveBotActivity({ project, threads, localLastVisitedAt, chatThreadIds }),
  };
}

/** The `/projects` key of a bot's settings page. */
export function useBotSettingsKey(row: BotRow): string | null {
  const project = useProject({ environmentId: row.environmentId, projectId: row.projectId });
  const grouping = useClientSettings(selectProjectGroupingSettings);
  return project === null ? null : deriveLogicalProjectKeyFromSettings(project, grouping);
}

/** Where a bot waits on the user: a question on Home, or a conversation that needs an answer. */
export type BotQuestion =
  | { readonly on: "home"; readonly title: string; readonly hash: string }
  | { readonly on: "conversation"; readonly title: string; readonly threadId: ThreadId };

export function useBotQuestion(row: BotRow): BotQuestion | null {
  const entry = useHomeFeed().entries.find(
    ({ environmentId, card }) =>
      environmentId === row.environmentId &&
      card.projectId === row.projectId &&
      (card.content.type === "question" || card.content.type === "suggestion") &&
      card.response === null,
  );
  if (entry) {
    return { on: "home", title: entry.card.content.title, hash: homeFeedCardAnchor(entry) };
  }
  return row.waiting === null
    ? null
    : {
        on: "conversation",
        title: row.waiting.preview ?? "Waiting for your answer",
        threadId: row.waiting.threadId,
      };
}

/** The bot a new conversation is being written to, so lists can show it before it exists. */
export function useDraftBotKey(): string | null {
  const draftId = useParams({ strict: false, select: (params) => params.draftId });
  return useComposerDraftStore((store) => {
    const draft = draftId ? store.getDraftSession(DraftId.make(draftId)) : null;
    return draft ? `${draft.environmentId}:${draft.projectId}` : null;
  });
}

/** Bots with a question on Home, or work or a conversation that needs the user, and how many. */
export function useWaitingBots(): ReadonlyMap<string, number> {
  const feed = useHomeFeed();
  const bots = useBotRows();
  const nowMinute = useNowMinute();
  return homeWaitingBots(feed.entries, bots, Date.parse(`${nowMinute}:00.000Z`), useProgress());
}
