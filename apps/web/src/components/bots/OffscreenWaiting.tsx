import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { observeResize } from "../../lib/observeResize";

/** Which way the bots that wait on the user are, when the rail has scrolled them out of sight. */
export function OffscreenWaiting() {
  const [hidden, setHidden] = useState({ above: 0, below: 0 });
  const [listen] = useState(() => (node: HTMLDivElement | null) => {
    const viewport = node?.parentElement?.querySelector<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    );
    if (!viewport) return undefined;
    const openBot = () => viewport.querySelector("[data-bot-greets] [aria-current=page]");
    let openBotShown = true;
    const count = () => {
      const box = viewport.getBoundingClientRect();
      const open = openBot()?.getBoundingClientRect();
      openBotShown = open !== undefined && open.top >= box.top - 1 && open.bottom <= box.bottom + 1;
      let above = 0;
      let below = 0;
      for (const bot of viewport.querySelectorAll("[data-waits]")) {
        const { top, bottom } = bot.getBoundingClientRect();
        const bots = Number(bot.getAttribute("data-waits"));
        if ((top + bottom) / 2 < box.top) above += bots;
        if ((top + bottom) / 2 > box.bottom) below += bots;
      }
      setHidden((current) =>
        current.above === above && current.below === below ? current : { above, below },
      );
    };
    count();
    viewport.addEventListener("scroll", count, { passive: true });
    const changes = new MutationObserver(count);
    changes.observe(viewport, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-waits"],
    });
    // This very notice takes room from the list, which must not cover the open bot.
    const stopResizing = observeResize(viewport, () => {
      if (openBotShown) openBot()?.scrollIntoView({ block: "nearest" });
      count();
    });
    return () => {
      viewport.removeEventListener("scroll", count);
      changes.disconnect();
      stopResizing();
    };
  });
  const reveal = (button: HTMLElement, where: "above" | "below") => {
    const viewport = button.parentElement?.parentElement?.querySelector<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    );
    const bots = [...(viewport?.querySelectorAll("[data-waits]") ?? [])];
    const bot =
      where === "below"
        ? bots.find(
            (node) =>
              node.getBoundingClientRect().bottom > viewport!.getBoundingClientRect().bottom,
          )
        : bots.findLast(
            (node) => node.getBoundingClientRect().top < viewport!.getBoundingClientRect().top,
          );
    bot?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const where = hidden.below > 0 ? "below" : hidden.above > 0 ? "above" : null;
  return (
    <div ref={listen} className="flex w-full shrink-0 justify-center">
      {where === null ? null : (
        <button
          type="button"
          aria-label={`${hidden[where]} waiting for you further ${where === "below" ? "down" : "up"}`}
          className="my-1.5 flex h-5.5 cursor-pointer items-center gap-0.5 rounded-full bg-warning ps-1.5 pe-2 font-semibold text-2xs text-black tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-black/60 focus-visible:ring-inset"
          onClick={(event) => reveal(event.currentTarget, where)}
        >
          {where === "below" ? (
            <ArrowDownIcon aria-hidden className="size-3" />
          ) : (
            <ArrowUpIcon aria-hidden className="size-3" />
          )}
          {hidden[where]}
        </button>
      )}
    </div>
  );
}
