import { type PointerEvent, useRef, useState } from "react";

/** Resting on a bot asks for its card; passing over it on the way elsewhere does not. */
const OPEN_MS = 450;
/** With a card out, the next bot's takes its place sooner, but not while the pointer sweeps by. */
const SWAP_MS = 170;
/** Time to cross the gap between a bot and its card. */
const CLOSE_MS = 200;

export interface OpenBotCard {
  readonly key: string;
  readonly anchor: HTMLElement;
  /** Opened from the keyboard, the card takes the focus and gives it back. */
  readonly focused: boolean;
  /** The view it was opened over. */
  readonly view: string;
}

/**
 * One card for the whole list, which moves from bot to bot instead of blinking off and on. It goes
 * with the view it was opened over, however that changes: a shortcut, or the sidebar hiding.
 */
export function useBotHoverCard(view: string) {
  // A closed card keeps its bot, so it can fade out as it was.
  const [card, setCard] = useState<OpenBotCard | null>(null);
  const [wanted, setOpen] = useState(false);
  const open = wanted && card?.view === view;
  // For good: coming back to that view is no reason to bring its card back.
  if (wanted && !open) setOpen(false);
  const timer = useRef<number | undefined>(undefined);
  const under = useRef<string | null>(null);
  // Once its card is closed, by a click or by Esc, the bot under the pointer stays quiet until left.
  const quiet = useRef<string | null>(null);
  const after = (ms: number, run: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, ms);
  };
  const show = (next: OpenBotCard) => {
    window.clearTimeout(timer.current);
    setCard(next);
    setOpen(true);
  };
  const closeSoon = () => {
    if (open && card?.focused !== true) after(CLOSE_MS, () => setOpen(false));
  };
  return {
    card,
    open,
    close: () => {
      window.clearTimeout(timer.current);
      quiet.current = under.current;
      setOpen(false);
    },
    openFromKeyboard: (key: string, anchor: HTMLElement) =>
      show({ key, anchor, focused: true, view }),
    rowProps: (key: string) => ({
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "mouse") return;
        under.current = key;
        if (event.buttons !== 0 || quiet.current === key) return;
        const anchor = event.currentTarget;
        if (open && card?.key === key) window.clearTimeout(timer.current);
        else after(open ? SWAP_MS : OPEN_MS, () => show({ key, anchor, focused: false, view }));
      },
      onPointerLeave: () => {
        under.current = null;
        quiet.current = null;
        window.clearTimeout(timer.current);
        closeSoon();
      },
    }),
    cardProps: {
      onPointerEnter: () => window.clearTimeout(timer.current),
      onPointerLeave: closeSoon,
    },
  };
}
