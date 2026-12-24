import { arrangeRequests, isRequest, type PillKind } from "@t3tools/client-runtime/state/pill";
import { ArrowDownIcon, ChevronDownIcon } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";
import { leaveGhost } from "./leaveGhost";

/** One thing the pill can say, as its face or as a row behind another face. */
export interface PillState {
  readonly kind: PillKind;
  /** The pill cross-fades when this changes; the same id updates in place. */
  readonly id: string;
  readonly icon?: ReactNode;
  readonly label?: ReactNode;
  /** Quieter text after the label; an open card says it in full instead. */
  readonly detail?: ReactNode;
  readonly clock?: ReactNode;
  readonly actions?: ReactNode;
  /** Actions too wide for a narrow pane, where they move from the face into the card. */
  readonly wideActions?: boolean;
  /** What the pill opens into, above its face. */
  readonly card?: ReactNode;
  /** A question opens by itself and waits; anything else opens when asked. */
  readonly asks?: boolean;
  /** Replaces icon, label and detail, such as a waveform. */
  readonly face?: ReactNode;
  /** Spoken when the state appears. */
  readonly announce?: "alert" | "status";
}

interface PillToggle {
  readonly id: string;
  readonly open: boolean;
  readonly asks: boolean;
}

const HOVER_OPEN_MS = 260;
const HOVER_CLOSE_MS = 180;
const FACE_LEAVE: Keyframe[] = [
  { opacity: 1, filter: "blur(0)" },
  { opacity: 0, filter: "blur(4px)" },
];
const PILL_LEAVE: Keyframe[] = [
  { opacity: 1, transform: "none" },
  { opacity: 0, transform: "translateY(4px) scale(0.92)" },
];

/** Sizes the frame to its content, so the frame can spring there while the content stays sharp. */
function followContent(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  const follow = () => {
    frame.style.width = `${content.offsetWidth}px`;
    frame.style.height = `${content.offsetHeight}px`;
  };
  follow();
  return observeResize(content, follow);
}

const faceLeaves = leaveGhost(FACE_LEAVE, 140);
const pillLeaves = leaveGhost(PILL_LEAVE, 170);

/** A question is about the end of the conversation, so the conversation makes room for its card. */
function makeRoom(card: HTMLDivElement | null) {
  const overlay = card?.closest<HTMLElement>("[data-chat-composer-overlay]");
  if (!card || !overlay) return;
  const room = () => overlay.style.setProperty("--pill-ask-height", `${card.offsetHeight}px`);
  room();
  const stop = observeResize(card, room);
  return () => {
    stop();
    overlay.style.removeProperty("--pill-ask-height");
  };
}

/**
 * Focus inside a card that closes goes to the request that takes its place. Otherwise it goes on
 * to the composer once a request is answered, and back to the pill from a card someone opened.
 */
function keepFocus(card: HTMLDivElement, asks: boolean) {
  if (!card.contains(document.activeElement)) return;
  const pill = card.closest("[data-pill]");
  const composer = card.closest("[data-chat-composer-stack]");
  queueMicrotask(() => {
    if (card.isConnected) return;
    const find = (selector: string) => pill?.querySelector<HTMLElement>(selector);
    const next =
      find("[data-pill-request]:not([inert] *)") ??
      (asks ? null : find("[data-pill-face]:enabled")) ??
      composer?.querySelector<HTMLElement>('[data-testid="composer-editor"]');
    next?.focus();
  });
}

/** While a card is open it keeps its room, if it asks something; closing, it fades. */
function attachCard(asks: boolean) {
  return (card: HTMLDivElement | null) => {
    if (card === null) return;
    const releaseRoom = asks ? makeRoom(card) : undefined;
    const leave = faceLeaves(card);
    return () => {
      keepFocus(card, asks);
      leave?.();
      releaseRoom?.();
    };
  };
}

const attachAskCard = attachCard(true);
const attachInfoCard = attachCard(false);

export function PillRow(props: {
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly actions?: ReactNode;
  readonly onClick?: (() => void) | undefined;
}) {
  const body = (
    <>
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
        {props.icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-start">
        <span className="font-medium">{props.label}</span>
        {props.detail ? <span className="ms-1.5 text-muted-foreground">{props.detail}</span> : null}
      </span>
    </>
  );
  const className =
    "flex min-h-8 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 [&_svg]:size-3.5 [&_svg]:shrink-0";
  return props.onClick ? (
    <button
      type="button"
      className={cn(
        className,
        "cursor-pointer outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      )}
      onClick={props.onClick}
    >
      {body}
      {props.actions}
    </button>
  ) : (
    <div className={className}>
      {body}
      {props.actions ? (
        <span className="flex shrink-0 items-center gap-1.5">{props.actions}</span>
      ) : null}
    </div>
  );
}

function Face(props: {
  readonly state: PillState;
  readonly open: boolean;
  readonly opens: boolean;
  /** Its card waits for an answer rather than informs. */
  readonly asks: boolean;
  readonly onToggle: () => void;
}) {
  const { state, open, opens } = props;
  const face = state.face ?? (
    <>
      {state.icon ? (
        <span aria-hidden className="flex shrink-0 items-center justify-center">
          {state.icon}
        </span>
      ) : null}
      <span
        key={typeof state.label === "string" ? state.label : "label"}
        ref={faceLeaves}
        className="pill-face-in min-w-0 truncate font-medium"
      >
        {state.label}
      </span>
      {state.detail && !(open && opens) ? (
        // Gives way entirely before the label loses even the fraction of a pixel that cuts a word.
        <span className="min-w-0 shrink-[1000000] truncate text-muted-foreground">
          {state.detail}
        </span>
      ) : null}
      {state.clock ? <span className="text-muted-foreground">{state.clock}</span> : null}
    </>
  );
  return (
    <div className="flex h-9 min-w-0 items-center justify-center text-xs">
      {/* One element whether it opens or not, so gaining a card does not restart what it shows. */}
      <button
        type="button"
        data-pill-face=""
        aria-expanded={opens ? open : undefined}
        disabled={!opens}
        className={cn(
          "flex h-9 min-w-0 items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset enabled:cursor-pointer [&_svg]:size-3.5 [&_svg]:shrink-0",
          state.actions ? "ps-3.5 pe-2" : "px-3.5",
        )}
        onPointerDown={(event) => event.preventDefault()}
        onClick={props.onToggle}
      >
        {face}
        {opens && props.asks ? (
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
              !open && "rotate-180",
            )}
          />
        ) : null}
      </button>
      {state.actions ? (
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 pe-1.5",
            state.wideActions && opens && "@max-lg:hidden",
          )}
        >
          {state.actions}
        </span>
      ) : null}
    </div>
  );
}

function Pill(props: {
  readonly state: PillState;
  /** The open request; under a face that presses more it keeps its card. */
  readonly request: PillState | null;
  readonly behind: ReadonlyArray<PillState>;
  readonly tint: string | null;
  readonly onFront: (id: string) => void;
}) {
  const { state, behind } = props;
  const shown = props.request ?? state;
  const asks = shown.asks === true;
  const [toggle, setToggle] = useState<PillToggle | null>(null);
  // What someone opened or closed by hand holds for that card alone, not for its next turn. A
  // request keeps its choice while another one is in front.
  if (toggle !== null && toggle.id !== shown.id && !toggle.asks) setToggle(null);
  // The state the pointer rests on, by id: what replaces it under the pointer does not open.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hovered = hoveredId === state.id;
  const opens = shown.card != null || behind.length > 0;
  const asked = toggle?.id === shown.id ? toggle.open : null;
  const open = opens && (asked ?? (asks || hovered));
  const hoverTimer = useRef<number | undefined>(undefined);
  const hover = (id: string | null) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(
      () => setHoveredId(id),
      id === null ? HOVER_CLOSE_MS : HOVER_OPEN_MS,
    );
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the hover timer with the pill
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const setOpen = (next: boolean) => {
    window.clearTimeout(hoverTimer.current);
    setHoveredId(null);
    // Closed is how everything but a question rests, so only a question has to remember it.
    setToggle(next || asks ? { id: shown.id, open: next, asks } : null);
  };
  const close = useEffectEvent(() => setOpen(false));
  const closesOutside = open && !asks;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for a press outside the open card and for Escape, which nothing inside it can see
  useEffect(() => {
    if (!closesOutside) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      // The card's own menus and tooltips render in portals.
      if (!(target instanceof Element) || target.closest("[data-pill], [data-base-ui-portal]")) {
        return;
      }
      close();
    };
    // Opening the card leaves focus in the composer, whose own use of Escape comes first.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closesOutside]);

  return (
    <div
      ref={pillLeaves}
      data-pill={state.kind}
      data-pill-ghosts=""
      data-pill-open={open || undefined}
      className="pill-frame pointer-events-auto relative isolate overflow-clip rounded-3xl text-foreground"
      style={props.tint === null ? undefined : ({ "--pill-tint": props.tint } as CSSProperties)}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && opens) hover(state.id);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") hover(null);
      }}
    >
      <div
        ref={followContent}
        className={cn(
          "absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col",
          open ? "w-[min(26rem,100cqi)]" : "w-max max-w-[calc(100cqi-var(--pill-arrow-room))]",
        )}
      >
        {open ? (
          <div
            key={`card:${shown.id}`}
            ref={asks ? attachAskCard : attachInfoCard}
            className="pill-card-in min-w-0 p-1.5 pb-0 text-xs"
          >
            {shown.card}
            {state.wideActions && state.actions ? (
              <div className="flex flex-wrap items-center gap-1 px-1 pt-1 @lg:hidden">
                {state.actions}
              </div>
            ) : null}
            {behind.length > 0 ? (
              <div
                className={cn(
                  "max-h-[min(20rem,40dvh)] overflow-y-auto overscroll-contain [scrollbar-width:thin]",
                  shown.card != null && "mt-1.5 border-t border-foreground/8 pt-1.5",
                )}
              >
                {behind.map((item) => (
                  <div key={item.id}>
                    {/* A list of work in progress names each piece itself. */}
                    {item.kind === "progress" && item.card != null ? null : (
                      <PillRow
                        icon={item.icon}
                        label={item.label}
                        detail={item.clock ?? (item.card == null ? item.detail : undefined)}
                        actions={item.actions}
                        onClick={isRequest(item) ? () => props.onFront(item.id) : undefined}
                      />
                    )}
                    {isRequest(item) ? null : item.card}
                  </div>
                ))}
              </div>
            ) : null}
            <div aria-hidden className="mx-2 mt-1.5 h-px bg-foreground/8" />
          </div>
        ) : null}
        <div key={`face:${state.id}`} ref={faceLeaves} className="pill-face-in">
          <Face
            state={state}
            open={open}
            opens={opens}
            asks={asks}
            // Opened by the pointer resting on it, a click keeps it open.
            onToggle={() => setOpen(!open || (asked === null && !asks))}
          />
        </div>
      </div>
      {state.announce ? (
        <span key={`says:${state.id}`} role={state.announce} className="sr-only">
          {state.label} {state.detail}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The pill above the composer: one floating capsule for everything live in a conversation. It
 * sits out of flow, so it can come, go and grow without moving a message.
 */
export function PillShell(props: {
  readonly face: PillState | null;
  readonly behind: ReadonlyArray<PillState>;
  /** The request whose card is open, by the id of its state. */
  readonly front: string | null;
  readonly onFront: (id: string) => void;
  /** The bot's coat, mixed faintly into the glass. */
  readonly tint: string | null;
  readonly scroll: { readonly summary: string | null; readonly onClick: () => void } | null;
  /** Under a composer that sits in the middle of the page, where a headline has the space above. */
  readonly below?: boolean | undefined;
}) {
  const { below = false, scroll } = props;
  const { face, request, behind } = arrangeRequests(props, props.front);
  return (
    <div
      data-pill-anchor=""
      className={cn(
        "@container pointer-events-none absolute inset-x-0 z-20 flex h-9 justify-center",
        below ? "top-full mt-3 items-start" : "bottom-full mb-2 items-end",
      )}
      style={{ "--pill-arrow-room": scroll ? "6rem" : "0rem" } as CSSProperties}
    >
      <div data-pill-ghosts="" className="group/pill relative">
        {face === null ? null : (
          <Pill
            state={face}
            request={request}
            behind={behind}
            tint={props.tint}
            onFront={props.onFront}
          />
        )}
        {scroll === null ? null : (
          <div
            className={cn(
              "pill-arrow-in pointer-events-auto",
              face !== null &&
                // An open card can be as wide as a narrow pane, with no room beside it.
                "absolute start-full bottom-1 ms-2 @max-lg:group-has-data-pill-open/pill:hidden",
            )}
          >
            <Button
              data-scroll-to-end="true"
              aria-label={["Scroll to end", scroll.summary].filter(Boolean).join(" · ")}
              size={face === null || scroll.summary !== null ? "xs" : "icon-sm"}
              variant="glass"
              onPointerDown={(event) => event.preventDefault()}
              onClick={scroll.onClick}
            >
              <ArrowDownIcon className="size-3.5" />
              {face === null ? "Scroll to end" : null}
              {scroll.summary === null ? null : (
                <span className="text-muted-foreground">
                  {face === null ? <span aria-hidden>· </span> : null}
                  {scroll.summary}
                </span>
              )}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
