import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { splitPinnedBots, type BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { organizeSidebar, sidebarBotKey } from "@t3tools/client-runtime/state/sidebar-sections";
import type { ContextMenuItem, SidebarSectionId } from "@t3tools/contracts";
import { useParams, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type MouseEvent } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { isElectron } from "../../env";
import { useBotRows } from "../../hooks/useBotRows";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useProjectPin } from "../../hooks/useProjectGroupUpdate";
import { useClientSettings } from "../../hooks/useSettings";
import { useTerminalFocus } from "../../hooks/useTerminalFocus";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  shouldShowThreadJumpHintsForModifiers,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../../keybindings";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { readLocalApi } from "../../localApi";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { useShortcutModifierState } from "../../shortcutModifierState";
import { useProjects, useQuietThreadShell } from "../../state/entities";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useSidebarLayout } from "../../state/sidebarLayout";
import { buildThreadRouteParams } from "../../threadRoutes";
import { resolveAdjacentThreadId, useThreadJumpHintsVisible } from "../Sidebar.logic";
import { moveToSectionMenu, type SidebarSectionsApi } from "./sidebarSectionsContext";
import type { SidebarEntry } from "./SidebarSections";

/** The bot whose conversation, new conversation, background thread, or activity page the route shows. */
export function useActiveBotKey(): string | null {
  const routeThreadRef = useThreadRouteRef();
  const routeThread = useQuietThreadShell(routeThreadRef);
  const activityEnvironmentId = useParams({
    strict: false,
    select: (params) => params.environmentId,
  });
  const activityProjectId = useParams({ strict: false, select: (params) => params.projectId });
  const draftId = useParams({ strict: false, select: (params) => params.draftId });
  const draftKey = useComposerDraftStore((store) => {
    const draft = draftId ? store.getDraftSession(DraftId.make(draftId)) : null;
    return draft ? `${draft.environmentId}:${draft.projectId}` : null;
  });
  if (routeThread !== null) return `${routeThread.environmentId}:${routeThread.projectId}`;
  if (draftKey !== null) return draftKey;
  if (activityEnvironmentId && activityProjectId) {
    return `${activityEnvironmentId}:${activityProjectId}`;
  }
  return null;
}

/** Opens a bot's conversation, starting one when the bot has none yet. */
export function useOpenBot() {
  const router = useRouter();
  const handleNewThread = useNewThreadHandler();
  return (row: BotRow) => {
    if (row.mainThreadId === null) {
      return handleNewThread(scopeProjectRef(row.environmentId, row.projectId));
    }
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({
        environmentId: row.environmentId,
        threadId: row.mainThreadId,
      }),
    });
  };
}

/** Right-click on a bot: talk to it anew, pin it, open its activity or settings, or move it. */
function useBotContextMenu(
  onNavigate: (() => void) | undefined,
  sections: SidebarSectionsApi | null,
) {
  const router = useRouter();
  const newConversation = useNewThreadHandler();
  const projects = useProjects();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const { canPinProjectGroup, setProjectGroupPinned } = useProjectPin();
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const show = async (row: BotRow, event: MouseEvent) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    const group = {
      memberProjects: [
        { environmentId: row.environmentId, id: row.projectId, environmentLabel: row.machineLabel },
      ],
      pinned: row.pinnedAt !== null,
    };
    const moveMenu = moveToSectionMenu(sections, sidebarBotKey(row.environmentId, row.projectId));
    const items: Array<ContextMenuItem> = [
      { id: "new-conversation", label: "New conversation" },
      { id: "pin", label: group.pinned ? "Unpin" : "Pin", disabled: !canPinProjectGroup(group) },
    ];
    if (row.activityThreadCount > 0) {
      items.push({ id: "activity", label: `Activity (${row.activityThreadCount})` });
    }
    items.push({ id: "shared", label: "Shared content" });
    items.push({ id: "settings", label: "Bot settings" });
    items.push(...moveMenu.items);
    setMenuKey(row.key);
    const action = await api.contextMenu
      .show(items, { x: event.clientX, y: event.clientY })
      .finally(() => setMenuKey(null));
    if (moveMenu.handle(action)) return;
    if (action === "pin") setProjectGroupPinned(group, !group.pinned);
    if (action === "new-conversation") {
      onNavigate?.();
      void newConversation(scopeProjectRef(row.environmentId, row.projectId));
    }
    if (action === "settings") {
      const project = projects.find(
        ({ environmentId, id }) => environmentId === row.environmentId && id === row.projectId,
      );
      if (project === undefined) return;
      onNavigate?.();
      void router.navigate({
        to: "/projects/$projectKey",
        params: { projectKey: deriveLogicalProjectKeyFromSettings(project, grouping) },
      });
    }
    if (action === "shared") {
      onNavigate?.();
      void router.navigate({
        to: "/bots/$environmentId/$projectId/shared",
        params: { environmentId: row.environmentId, projectId: row.projectId },
        search: { tab: "media" },
      });
    }
    if (action === "activity") {
      onNavigate?.();
      void router.navigate({
        to: "/bots/$environmentId/$projectId/activity",
        params: { environmentId: row.environmentId, projectId: row.projectId },
      });
    }
  };
  return { menuKey, show };
}

export const botKey = (row: BotRow) => sidebarBotKey(row.environmentId, row.projectId);

/**
 * The bots in the viewer's own order, with everything a list of them needs: who is open, the jump
 * and next/previous shortcuts, and the right-click menu.
 */
export function useBotRoster(onNavigate?: () => void) {
  const botRows = useBotRows();
  const { pinned, unpinned } = splitPinnedBots(botRows);
  const { layout, loaded: layoutLoaded, update } = useSidebarLayout();
  const [editingSectionId, setEditingSectionId] = useState<SidebarSectionId | null>(null);
  const sectionsApi: SidebarSectionsApi = { layout, update, editingSectionId, setEditingSectionId };
  const organized = organizeSidebar<SidebarEntry>(
    layout,
    botRows
      // A pinned bot stands among the pins alone, whatever section it is in.
      .filter((row) => row.pinnedAt === null)
      .map((row) => ({ sidebarKey: botKey(row), row })),
  );
  const placedKeys = new Set(
    organized.sections.flatMap((entry) => entry.items.map((item) => item.sidebarKey)),
  );
  const unsortedBots = unpinned.filter((row) => !placedKeys.has(botKey(row)));
  // Jump shortcuts and next/previous follow the bots in the order shown: pins, sections, the rest.
  const rows = [
    ...new Map(
      [
        ...pinned,
        ...organized.sections.flatMap((entry) =>
          entry.section.collapsed ? [] : entry.items.map((item) => item.row),
        ),
        ...unsortedBots,
      ].map((row) => [row.key, row]),
    ).values(),
  ];
  const contextMenu = useBotContextMenu(onNavigate, sectionsApi);
  const activeKey = useActiveBotKey();
  const openBot = useOpenBot();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcutModifiers = useShortcutModifierState();
  const terminalFocused = useTerminalFocus();
  const shortcutContext = {
    terminalFocus: terminalFocused,
    modelPickerOpen: isModelPickerOpen(),
    isWeb: !isElectron,
    isDesktop: isElectron,
  };
  const showJumpHints = useThreadJumpHintsVisible(
    shouldShowThreadJumpHintsForModifiers(shortcutModifiers, keybindings, {
      platform: navigator.platform,
      context: shortcutContext,
    }),
  );
  const jumpLabelByKey = new Map<string, string>();
  if (showJumpHints) {
    for (const [index, row] of rows.entries()) {
      const label = shortcutLabelForCommand(keybindings, threadJumpCommandForIndex(index), {
        platform: navigator.platform,
        context: shortcutContext,
      });
      if (label === null) break;
      jumpLabelByKey.set(row.key, label);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for bot jump and next/previous shortcuts over the current list
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        context: {
          terminalFocus: isTerminalFocused(),
          modelPickerOpen: isModelPickerOpen(),
          isWeb: !isElectron,
          isDesktop: isElectron,
        },
      });
      const direction = threadTraversalDirectionFromCommand(command);
      const targetKey =
        direction !== null
          ? resolveAdjacentThreadId({
              threadIds: rows.map((row) => row.key),
              currentThreadId: activeKey,
              direction,
            })
          : (rows[threadJumpIndexFromCommand(command ?? "") ?? -1]?.key ?? null);
      const target = rows.find((row) => row.key === targetKey);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      onNavigate?.();
      void openBot(target);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeKey, keybindings, onNavigate, openBot, rows]);

  return {
    botRows,
    pinned,
    organized,
    unsorted: unsortedBots,
    /** Every bot on show, in order. */
    rows,
    sectionsApi,
    sectionsLoaded: layoutLoaded,
    activeKey,
    jumpLabelByKey,
    openBot,
    showContextMenu: contextMenu.show,
    /** The bot whose right-click menu is up. */
    menuKey: contextMenu.menuKey,
  };
}
