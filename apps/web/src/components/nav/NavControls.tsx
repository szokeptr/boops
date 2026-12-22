import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  ChartNoAxesColumnIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PanelLeftIcon,
  PanelTopIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { shortcutLabelForCommand } from "../../keybindings";
import { cn } from "../../lib/utils";
import {
  canNavigateHistory,
  type HistoryDirection,
  navigateHistory,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { SidebarProviderUpdatePill } from "../sidebar/SidebarProviderUpdatePill";
import { SidebarThreadUndoNotice } from "../sidebar/SidebarThreadUndoNotice";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "../sidebar/SidebarUpdatePill";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuShortcut, MenuTrigger } from "../ui/menu";
import { SidebarMenu, useSidebar, useSidebarVisibility } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useNavLayout } from "./navLayout";
import { useWaitingBots } from "./navPlace";

const T3ConnectSignInMenuItem = lazy(() =>
  import("../clerk/T3ConnectSignInMenuItem").then((module) => ({
    default: module.T3ConnectSignInMenuItem,
  })),
);

export function useShortcutLabel(command: Parameters<typeof shortcutLabelForCommand>[1]) {
  return shortcutLabelForCommand(useAtomValue(primaryServerKeybindingsAtom), command);
}

/** A toolbar button with its name and shortcut in a tooltip. */
export function NavButton(props: {
  readonly label: string;
  readonly shortcut?: string | null | undefined;
  readonly disabled?: boolean;
  readonly side?: "bottom" | "top" | "right" | undefined;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={props.label}
            disabled={props.disabled}
            onClick={props.onClick}
          />
        }
      >
        {props.children}
      </TooltipTrigger>
      <TooltipPopup side={props.side ?? "bottom"}>
        <span className="flex items-center gap-2">
          {props.label}
          {props.shortcut ? <Kbd>{props.shortcut}</Kbd> : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}

/** Hide the navigation, back, forward: beside the window's own buttons, and always in one spot. */
export function NavControls(props: { readonly roomless: boolean }) {
  const layout = useNavLayout();
  const { toggleSidebar } = useSidebar();
  const visible = useSidebarVisibility();
  const waiting = useWaitingBots().size;
  const what = layout === "shelf" ? "shelf" : layout === "rooms" ? "room" : "sidebar";
  return (
    <div
      role="group"
      aria-label="Window navigation"
      className="pointer-events-auto flex items-center gap-0.5 [-webkit-app-region:no-drag]"
    >
      <NavButton
        label={visible ? `Hide ${what}` : `Show ${what}`}
        shortcut={useShortcutLabel("sidebar.toggle")}
        disabled={props.roomless}
        onClick={toggleSidebar}
      >
        <span className="relative flex">
          {layout === "shelf" ? <PanelTopIcon /> : <PanelLeftIcon />}
          {visible || layout === "rooms" || waiting === 0 ? null : (
            <span
              aria-hidden
              className="absolute -end-0.75 -top-0.75 size-2 rounded-full bg-warning ring-2 ring-background"
            />
          )}
        </span>
      </NavButton>
      <HistoryButton direction="back" />
      <HistoryButton direction="forward" />
    </div>
  );
}

function HistoryButton(props: { readonly direction: HistoryDirection }) {
  const back = props.direction === "back";
  // The history only changes with the location.
  const disabled = useLocation({ select: () => !canNavigateHistory(props.direction) });
  return (
    <NavButton
      label={back ? "Back" : "Forward"}
      shortcut={useShortcutLabel(back ? "navigation.back" : "navigation.forward")}
      disabled={disabled}
      onClick={() => navigateHistory(props.direction)}
    >
      {back ? <ChevronLeftIcon /> : <ChevronRightIcon />}
    </NavButton>
  );
}

/** Looks like the search field it opens. */
export function NavSearchField() {
  const shortcut = useShortcutLabel("commandPalette.toggle");
  return (
    <button
      type="button"
      aria-label="Search"
      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg bg-foreground/[0.055] px-2.5 text-muted-foreground text-sm outline-none transition-colors hover:bg-foreground/[0.085] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [-webkit-app-region:no-drag]"
      onClick={() => openCommandPalette()}
    >
      <SearchIcon aria-hidden className="size-4 shrink-0 opacity-80" />
      <span className="min-w-0 flex-1 truncate text-start">Search</span>
      {shortcut ? <span className="shrink-0 text-xs">{shortcut}</span> : null}
    </button>
  );
}

/** The things you visit now and then, behind one gear. */
export function NavSettingsMenu(props: {
  readonly side?: "top" | "bottom" | "right";
  readonly align?: "start" | "end";
  readonly children?: ReactNode;
}) {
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
        <TooltipPopup side={props.side ?? "top"}>Settings and more</TooltipPopup>
      </Tooltip>
      <MenuPopup side={props.side ?? "top"} align={props.align ?? "end"}>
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
export function NavNotices() {
  return (
    <>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
    </>
  );
}

// The update button is glass over the page; here it lies on the navigation.
const ON_NAV_CLASS =
  "[--background:var(--nav-surface)] [--sidebar-control-surface:color-mix(in_srgb,var(--nav-surface),var(--contrast-foreground)_7%)]";

/** Undo for the last thing done, and an update when there is one. */
export function NavStatus() {
  return (
    <SidebarMenu className={cn(ON_NAV_CLASS, "min-w-0 flex-1 flex-row items-center")}>
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
    </SidebarMenu>
  );
}

/** An update when there is one, where there is room for its icon alone. */
export function NavUpdate() {
  return (
    <SidebarMenu className={cn(ON_NAV_CLASS, "w-auto flex-row empty:hidden")}>
      <SidebarUpdatePill />
    </SidebarMenu>
  );
}

/** Notices for layouts without a footer, in the window's corner. */
export function NavFloatingNotices() {
  return (
    <SidebarMenu className="fixed bottom-3 left-3 z-20 w-60 empty:hidden [[data-nav-layout=rooms]_&]:left-[calc(var(--nav-rail-width)+0.75rem)]">
      <NavNotices />
      <SidebarThreadUndoNotice />
    </SidebarMenu>
  );
}

export const navRowClassName = cn(
  "flex w-full min-w-0 cursor-pointer items-center text-start outline-hidden transition-colors duration-100",
  "hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);
