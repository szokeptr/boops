import { ReplyIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { replySwipeBubble } from "../../lib/replySwipe";
import { cn } from "../../lib/utils";
import { canScrollHorizontally, isMomentumTail } from "../HistorySwipeNavigation";

const AXIS_LOCK_DISTANCE = 8;
const MOMENTUM_SAMPLES = 5;
/** The bubble never travels further than this, however far the fingers go. */
const MAX_TRAVEL = 96;
/** Bubble travel at which letting go replies. */
const REPLY_AT = 48;
const BADGE_SIZE = 28;
// Browsers do not say when the fingers lift; the desktop app does.
const WEB_RELEASE_MS = 140;
const SETTLE = "translate 340ms cubic-bezier(0.22, 1, 0.36, 1)";

interface Tracking {
  readonly kind: "tracking";
  readonly bubble: HTMLElement;
  readonly lane: HTMLElement | null;
  distance: number;
  deltas: number[];
  armed: boolean;
}

type Gesture =
  | Tracking
  | { readonly kind: "pending"; readonly path: EventTarget[]; sumX: number; sumY: number }
  // Not a reply swipe, or one already decided: the rest of its events are ignored.
  | { readonly kind: "ignored" };

/**
 * Two fingers to the left over a message replies to it, as in the phone app. One listener serves
 * the whole timeline and moves the bubble itself, so a swipe renders nothing.
 */
export function TimelineReplySwipe(props: {
  readonly viewport: HTMLElement | null;
  readonly onReply: (messageId: string) => void;
}) {
  const { viewport } = props;
  const badgeRef = useRef<HTMLDivElement>(null);
  const reply = useStableCallback(props.onReply);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- wheel and desktop trackpad listeners drive the swiped bubble's position
  useEffect(() => {
    const badge = badgeRef.current;
    if (viewport === null || badge === null) return;
    let gesture: Gesture | null = null;
    let releaseTimer: number | undefined;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const place = (tracking: Tracking) => {
      const travel = MAX_TRAVEL * (1 - Math.exp(-tracking.distance / MAX_TRAVEL));
      const progress = Math.min(1, travel / REPLY_AT);
      const armed = travel >= REPLY_AT;
      tracking.bubble.style.translate = `${-travel}px 0`;
      badge.style.opacity = String(progress);
      badge.style.scale = String(0.6 + 0.4 * progress);
      if (armed !== tracking.armed) {
        tracking.armed = armed;
        badge.toggleAttribute("data-armed", armed);
        if (armed && !reduceMotion) {
          badge.animate([{ scale: "1" }, { scale: "1.25" }, { scale: "1" }], {
            duration: 180,
            easing: "ease-out",
          });
        }
      }
    };
    const start = (bubble: HTMLElement): Tracking => {
      const lane = bubble.closest<HTMLElement>("[data-timeline-root]");
      const bubbleRect = bubble.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const visibleTop = Math.max(bubbleRect.top, viewportRect.top);
      const visibleBottom = Math.min(bubbleRect.bottom, viewportRect.bottom);
      badge.style.left = `${bubbleRect.right - viewportRect.left - BADGE_SIZE - 4}px`;
      badge.style.top = `${(visibleTop + visibleBottom) / 2 - viewportRect.top - BADGE_SIZE / 2}px`;
      badge.style.transition = "none";
      bubble.style.transition = "none";
      // The lane clips its rows, and this bubble leaves it.
      if (lane) lane.style.overflow = "visible";
      lane?.toggleAttribute("data-reply-swiping", true);
      return { kind: "tracking", bubble, lane, distance: 0, deltas: [], armed: false };
    };
    const settle = ({ bubble, lane }: Tracking) => {
      const rest = () => {
        bubble.style.removeProperty("transition");
        bubble.style.removeProperty("translate");
        lane?.style.removeProperty("overflow");
        lane?.removeAttribute("data-reply-swiping");
      };
      badge.style.transition = "opacity 160ms ease-out, scale 160ms ease-out";
      badge.style.opacity = "0";
      badge.style.scale = "0.6";
      badge.removeAttribute("data-armed");
      if (reduceMotion) return rest();
      bubble.style.transition = SETTLE;
      bubble.style.translate = "0px 0";
      bubble.addEventListener("transitionend", rest, { once: true });
    };
    const release = () => {
      if (gesture?.kind === "tracking") {
        const { armed, bubble } = gesture;
        settle(gesture);
        const messageId = bubble.closest<HTMLElement>("[data-message-id]")?.dataset.messageId;
        if (armed && messageId !== undefined) reply(messageId);
      }
      gesture = { kind: "ignored" };
    };
    const end = () => {
      if (gesture?.kind === "tracking") release();
      gesture = null;
    };

    const onWheel = (event: WheelEvent) => {
      if (window.desktopBridge === undefined) {
        window.clearTimeout(releaseTimer);
        releaseTimer = window.setTimeout(end, WEB_RELEASE_MS);
      }
      if (gesture === null) {
        gesture =
          event.ctrlKey || event.shiftKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL
            ? { kind: "ignored" }
            : { kind: "pending", path: event.composedPath(), sumX: 0, sumY: 0 };
      }
      if (gesture.kind === "ignored") return;
      if (gesture.kind === "pending") {
        gesture.sumX += event.deltaX;
        gesture.sumY += event.deltaY;
        const { path, sumX, sumY } = gesture;
        if (Math.abs(sumX) + Math.abs(sumY) < AXIS_LOCK_DISTANCE) return;
        const bubble =
          sumX > Math.abs(sumY) && !canScrollHorizontally(path, sumX)
            ? replySwipeBubble(path)
            : null;
        gesture = bubble === null ? { kind: "ignored" } : start(bubble);
        if (gesture.kind === "ignored") return;
      }
      if (event.deltaX === 0 && event.deltaY === 0) return release();
      gesture.deltas = [...gesture.deltas.slice(1 - MOMENTUM_SAMPLES), event.deltaX];
      if (isMomentumTail(gesture.deltas)) return release();
      gesture.distance = Math.max(0, gesture.distance + event.deltaX);
      place(gesture);
    };

    const unsubscribeScrollBegin = window.desktopBridge?.onTrackpadScrollBegin(() => {
      if (gesture?.kind === "ignored") gesture = null;
    });
    const unsubscribeScrollEnd = window.desktopBridge?.onTrackpadScrollEnd(end);
    viewport.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.clearTimeout(releaseTimer);
      if (gesture?.kind === "tracking") settle(gesture);
      unsubscribeScrollBegin?.();
      unsubscribeScrollEnd?.();
      viewport.removeEventListener("wheel", onWheel);
    };
  }, [viewport, reply]);

  return (
    <div
      ref={badgeRef}
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-20 flex size-7 items-center justify-center rounded-full bg-foreground/10 text-muted-foreground opacity-0",
        "data-armed:bg-foreground data-armed:text-background",
      )}
      data-reply-swipe-badge=""
    >
      <ReplyIcon className="size-4" />
    </div>
  );
}
