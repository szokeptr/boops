import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from "react";

import {
  botClicked,
  branchToggled,
  followOpenBot,
  isBranchOpen,
  NO_BRANCHES,
  pointerEntered,
  pointerLeft,
  pointerRested,
} from "./sidebarBranches.logic";

/** Long enough to tell stopping on a bot from passing through it on the way to the next. */
const REST_MS = 240;
/** Crossing the gap to a bot's card and back is not leaving. */
const LEAVE_MS = 150;
/** With motion reduced, no transition says when a branch has its full height. */
const UNFOLDED_MS = 60;

/** The sidebar's open branches, and the handlers that keep its rows still under the pointer. */
export function useSidebarBranches(openBot: string | null) {
  const [stored, setState] = useState(NO_BRANCHES);
  const state = followOpenBot(stored, openBot);
  if (state !== stored) setState(state);
  const timer = useRef<number | undefined>(undefined);
  const rest = (key: string) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => setState((current) => pointerRested(current, key)),
      REST_MS,
    );
  };
  const inList = useRef(false);
  const leaving = useRef<number | undefined>(undefined);
  const openRow = useRef<HTMLElement | null>(null);
  // Only what opened or folded since the pointer came in is worth scrolling for: the list otherwise
  // stays where the user left it.
  const moved = useRef(false);
  // Scrolling moves rows too, so a branch cut off by the footer waits for the pointer to leave.
  const reveal = () => {
    if (moved.current && !inList.current) openRow.current?.scrollIntoView({ block: "nearest" });
  };
  const clickedRow = useRef<Element | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the DOM, once, to a bot opened by a shortcut or from another page
  useEffect(() => {
    if (openBot === null) return undefined;
    moved.current = true;
    if (clickedRow.current !== openRow.current) {
      openRow.current?.scrollIntoView({ block: "nearest" });
    }
    clickedRow.current = null;
    const unfolded = window.setTimeout(() => {
      if (!inList.current) openRow.current?.scrollIntoView({ block: "nearest" });
    }, UNFOLDED_MS);
    return () => window.clearTimeout(unfolded);
  }, [openBot]);
  return {
    /** Ref for the open bot's row, which comes into sight with all that stands under it. */
    openRowRef: (node: HTMLElement | null) => {
      openRow.current = node;
    },
    /** For when a branch has finished opening or folding. */
    branchMoved: reveal,
    isOpen: (key: string) => isBranchOpen(state, openBot, key),
    toggle: (key: string, open: boolean) => {
      moved.current = true;
      setState((current) => branchToggled(current, openBot, key, open));
    },
    listProps: {
      onClickCapture: (event: MouseEvent) => {
        clickedRow.current =
          event.detail === 0 ? null : (event.target as Element).closest("[data-bot-greets]");
      },
      onPointerEnter: (event: PointerEvent) => {
        // A finger leaves the list the moment it lifts.
        if (event.pointerType === "touch") return;
        window.clearTimeout(leaving.current);
        if (inList.current) return;
        inList.current = true;
        moved.current = false;
        setState(pointerEntered);
      },
      onPointerLeave: () => {
        window.clearTimeout(timer.current);
        window.clearTimeout(leaving.current);
        leaving.current = window.setTimeout(() => {
          inList.current = false;
          setState(pointerLeft);
          window.setTimeout(reveal, UNFOLDED_MS);
        }, LEAVE_MS);
      },
    },
    rowProps: (key: string) => ({
      onPointerEnter: () => {
        if (state.pending.has(key)) rest(key);
      },
      onPointerLeave: () => window.clearTimeout(timer.current),
      onClickCapture: (event: MouseEvent) => {
        // Enter on a focused row clicks it too, with no pointer to keep still for.
        if (event.detail === 0) return;
        setState((current) => botClicked(current, openBot, key));
        rest(key);
      },
    }),
  };
}
