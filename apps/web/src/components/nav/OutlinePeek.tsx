import { useRef, useState } from "react";

import { useSidebar } from "../ui/sidebar";
import { OutlineSidebar } from "./OutlineSidebar";

/** Crossing the window's edge on the way elsewhere should not bring the list out. */
const OPEN_AFTER_MS = 120;
const CLOSE_AFTER_MS = 220;

/** The hidden outline, back for as long as the pointer rests at the window's edge. */
export function OutlinePeek() {
  const { isMobile, open } = useSidebar();
  // "closing" keeps the list mounted while it slides out.
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  if (isMobile || open) return null;
  const show = () => {
    window.clearTimeout(timer.current);
    if (phase === "closed") {
      timer.current = window.setTimeout(() => setPhase("open"), OPEN_AFTER_MS);
    } else setPhase("open");
  };
  const hideSoon = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // A menu opened from the list hangs outside it.
      if (panel.current?.querySelector("[data-popup-open]")) return;
      setPhase((current) => (current === "closed" ? current : "closing"));
    }, CLOSE_AFTER_MS);
  };
  return (
    <>
      <div
        aria-hidden
        className="fixed inset-y-0 left-0 z-20 w-2 [-webkit-app-region:no-drag]"
        onPointerEnter={show}
        onPointerLeave={hideSoon}
      />
      {phase === "closed" ? null : (
        <div
          ref={panel}
          data-app-sidebar=""
          data-peek={phase}
          className="fixed inset-y-0 left-0 z-30 flex w-(--sidebar-width) flex-col overflow-hidden rounded-e-xl border-sidebar-border border-e bg-(--nav-surface) text-sidebar-foreground shadow-2xl transition-[translate,opacity] duration-200 ease-drawer starting:-translate-x-full data-[peek=closing]:-translate-x-full motion-reduce:transition-none"
          onPointerEnter={show}
          onPointerLeave={hideSoon}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && phase === "closing") setPhase("closed");
          }}
        >
          <OutlineSidebar />
        </div>
      )}
    </>
  );
}
