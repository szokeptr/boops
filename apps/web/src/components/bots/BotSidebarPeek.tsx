import { useRef, useState } from "react";

import { useSidebar } from "../ui/sidebar";
import BotSidebar from "./BotSidebar";

/** Crossing the window's edge on the way elsewhere should not bring the list out. */
const OPEN_MS = 120;
const CLOSE_MS = 220;
/** As long as the slide below. */
const SLIDE_MS = 200;
/** What the user is in the middle of: a menu, a bot's card, a drag, a section's new name. */
const BUSY = "[data-popup-open], [data-dragging], input:focus";

/** The hidden sidebar, back for as long as the pointer stays at the window's edge. */
export function BotSidebarPeek() {
  const { isMobile, open } = useSidebar();
  // "closing" keeps the list mounted while it slides out.
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  if (isMobile || open) {
    if (phase !== "closed") setPhase("closed");
    return null;
  }
  const after = (ms: number, run: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, ms);
  };
  const show = () => {
    if (phase === "closed") after(OPEN_MS, () => setPhase("open"));
    else {
      window.clearTimeout(timer.current);
      setPhase("open");
    }
  };
  const hide = () =>
    after(CLOSE_MS, () => {
      if (panel.current?.querySelector(BUSY)) {
        hide();
        return;
      }
      setPhase((current) => (current === "closed" ? current : "closing"));
      after(SLIDE_MS, () => setPhase("closed"));
    });
  return (
    <>
      <div
        aria-hidden
        className="fixed inset-y-0 left-0 z-20 w-2 [-webkit-app-region:no-drag]"
        onPointerEnter={show}
        onPointerLeave={hide}
      />
      {phase === "closed" ? null : (
        <div
          ref={panel}
          data-app-sidebar=""
          data-peek={phase}
          className="fixed inset-y-0 left-0 z-30 flex w-(--sidebar-width) flex-col overflow-hidden rounded-e-xl border-sidebar-border border-e bg-sidebar text-sidebar-foreground shadow-2xl transition-[translate] duration-200 ease-drawer starting:-translate-x-full data-[peek=closing]:-translate-x-full motion-reduce:transition-none"
          onPointerEnter={show}
          onPointerLeave={hide}
        >
          <BotSidebar />
        </div>
      )}
    </>
  );
}
