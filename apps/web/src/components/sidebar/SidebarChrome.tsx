import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  ChartNoAxesColumnIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  canNavigateHistory,
  type HistoryDirection,
  navigateHistory,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import {
  resolveEnvironmentIdentificationPillLabel,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuShortcut, MenuTrigger } from "../ui/menu";
import { SidebarMenu, SidebarTrigger, useSidebarVisibility } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";

const T3ConnectSignInMenuItem = lazy(() =>
  import("../clerk/T3ConnectSignInMenuItem").then((module) => ({
    default: module.T3ConnectSignInMenuItem,
  })),
);

type ShortcutCommand = Parameters<typeof shortcutLabelForCommand>[1];

function useShortcutLabel(command: ShortcutCommand) {
  const usagePageOpen = useLocation({ select: (location) => location.pathname === "/usage" });
  return shortcutLabelForCommand(useAtomValue(primaryServerKeybindingsAtom), command, {
    context: { usagePageOpen },
  });
}

/** Hide the sidebar, back, forward: beside the window's own buttons, open or not. */
export function SidebarWindowControls(props: {
  /** Whether a bot asks for the user, which a hidden sidebar would keep to itself. */
  readonly waiting: boolean;
}) {
  const visible = useSidebarVisibility();
  const label = visible ? "Hide sidebar" : "Show sidebar";
  return (
    <div
      role="group"
      aria-label="Window navigation"
      className="pointer-events-auto flex items-center gap-0.5 [-webkit-app-region:no-drag]"
    >
      <span className="relative flex">
        <Tooltip>
          <TooltipTrigger
            render={
              <SidebarTrigger
                variant="ghost-muted"
                aria-label={
                  !visible && props.waiting ? `${label}, a bot is waiting for you` : label
                }
              />
            }
          />
          <TooltipPopup side="bottom">
            <WithShortcut label={label} shortcut={useShortcutLabel("sidebar.toggle")} />
          </TooltipPopup>
        </Tooltip>
        {!visible && props.waiting ? (
          <span
            aria-hidden
            className="pointer-events-none absolute end-0.5 top-0.5 size-2 rounded-full bg-warning ring-2 ring-background"
          />
        ) : null}
      </span>
      {/* A phone's browser has its own, and the page needs the room. */}
      <span className="flex items-center gap-0.5 max-md:hidden">
        <HistoryButton direction="back" />
        <HistoryButton direction="forward" />
      </span>
    </div>
  );
}

function HistoryButton(props: { readonly direction: HistoryDirection }) {
  const back = props.direction === "back";
  const label = back ? "Back" : "Forward";
  // The history only changes with the location.
  const disabled = useLocation({ select: () => !canNavigateHistory(props.direction) });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={() => navigateHistory(props.direction)}
          />
        }
      >
        {back ? <ChevronLeftIcon /> : <ChevronRightIcon />}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <WithShortcut
          label={label}
          shortcut={useShortcutLabel(back ? "navigation.back" : "navigation.forward")}
        />
      </TooltipPopup>
    </Tooltip>
  );
}

function WithShortcut(props: { readonly label: string; readonly shortcut: string | null }) {
  return (
    <span className="flex items-center gap-2">
      {props.label}
      {props.shortcut ? <Kbd>{props.shortcut}</Kbd> : null}
    </span>
  );
}

/** The strip beside the window's buttons, which names the build when Appearance asks for a label. */
export function SidebarTitleBar() {
  const stageLabel = useEnvironmentStageLabel();
  const mode = useEnvironmentIdentificationMode();
  const pill = mode === "pill" ? resolveEnvironmentIdentificationPillLabel(stageLabel) : null;
  return (
    <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center justify-end px-3">
      {pill ? (
        <Badge data-environment-identification="pill" size="sm" variant="secondary">
          {pill}
        </Badge>
      ) : null}
    </div>
  );
}

/** Looks like the search field it opens. */
export function SidebarSearchField() {
  const shortcut = useShortcutLabel("commandPalette.toggle");
  return (
    <button
      type="button"
      aria-label="Search"
      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg bg-foreground/[0.055] px-2.5 text-sidebar-muted-foreground text-sm outline-none transition-colors hover:bg-foreground/[0.085] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={() => openCommandPalette()}
    >
      <SearchIcon aria-hidden className="size-4 shrink-0 opacity-80" />
      <span className="min-w-0 flex-1 truncate text-start">Search</span>
      {shortcut ? <span className="shrink-0 text-xs">{shortcut}</span> : null}
    </button>
  );
}

/** The things you visit now and then, behind one gear. */
export function SidebarMoreMenu(props: { readonly children?: ReactNode }) {
  const navigate = useNavigate();
  const usage = useShortcutLabel("usage.open");
  return (
    <Menu>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button variant="ghost-muted" size="icon-sm" aria-label="Settings and more" />
              }
            />
          }
        >
          <SettingsIcon />
        </TooltipTrigger>
        <TooltipPopup side="top">Settings and more</TooltipPopup>
      </Tooltip>
      <MenuPopup side="top" align="end">
        <MenuItem onClick={() => void navigate({ to: "/settings" })}>
          <SettingsIcon />
          Settings
        </MenuItem>
        <MenuItem onClick={() => void navigate({ to: "/usage" })}>
          <ChartNoAxesColumnIcon />
          Usage
          {usage ? <MenuShortcut>{usage}</MenuShortcut> : null}
        </MenuItem>
        <Suspense fallback={null}>
          <T3ConnectSignInMenuItem />
        </Suspense>
        {props.children ? (
          <>
            <MenuSeparator />
            {props.children}
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

/** Notices that take a line of their own, above the footer. */
export function SidebarNotices() {
  return (
    <>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
    </>
  );
}

/** Undo for the last thing done, and an update when there is one. */
export function SidebarStatus() {
  return (
    <SidebarMenu className="min-w-0 flex-1 flex-row items-center">
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
    </SidebarMenu>
  );
}
