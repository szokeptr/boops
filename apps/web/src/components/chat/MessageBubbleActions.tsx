import { MESSAGE_QUICK_REACTIONS } from "@t3tools/client-runtime/message-reactions";
import type { ContextMenuItem } from "@t3tools/contracts";
import { ReplyIcon } from "lucide-react";
import { useRef, type MouseEvent } from "react";

import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { readLocalApi } from "../../localApi";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { MessageReactionController } from "./MessageReactions";

/**
 * Where a bubble's actions float: over the seam below it, where two stacked bubbles have only
 * padding. Touch has no hover, so there they sit in line with the bubble.
 */
export const MESSAGE_BUBBLE_ACTIONS_CLASS_NAME = cn(
  "flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 pointer-coarse:opacity-100",
  "pointer-fine:pointer-events-none pointer-fine:absolute pointer-fine:-bottom-0.75 pointer-fine:z-10 pointer-fine:translate-y-1/2 pointer-fine:rounded-full pointer-fine:border pointer-fine:border-border pointer-fine:bg-popover pointer-fine:px-1 pointer-fine:shadow-xs",
  "pointer-fine:focus-within:pointer-events-auto in-data-reply-swiping:invisible",
);

/** Marks the bubble the draft is answering. */
export const MESSAGE_REPLY_TARGET_CLASS_NAME = "outline-2 -outline-offset-2 outline-foreground/45";

export function MessageReplyButton(props: { readonly onReply: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label="Reply"
            onClick={props.onReply}
          />
        }
      >
        <ReplyIcon className="size-3.5" />
      </TooltipTrigger>
      <TooltipPopup side="top">Reply</TooltipPopup>
    </Tooltip>
  );
}

// These keep the browser's own menu, which can copy, open or save them.
const NATIVE_MENU_TARGETS = "a[href], img, video, audio, input, textarea, [contenteditable=true]";

/**
 * Right-click on a bubble: reply, react, copy, edit. Links, media and text the user selected
 * first keep the native menu, whose items act on exactly that.
 */
export function useMessageBubbleMenu(input: {
  readonly onReply: (() => void) | undefined;
  readonly onEdit: (() => void) | undefined;
  readonly copyText: string;
  readonly reaction: MessageReactionController;
}) {
  // macOS selects the word under the pointer before `contextmenu`, so ask on the press instead.
  const hadSelectionRef = useRef(false);
  const onMouseDownCapture = () => {
    hadSelectionRef.current = window.getSelection()?.isCollapsed === false;
  };
  const onContextMenu = async (event: MouseEvent<HTMLElement>) => {
    const api = readLocalApi();
    const bubble = event.currentTarget;
    if (
      !api ||
      event.defaultPrevented ||
      hadSelectionRef.current ||
      !(event.target instanceof Element) ||
      event.target.closest(NATIVE_MENU_TARGETS)
    ) {
      return;
    }
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    const { onReply, onEdit, copyText, reaction } = input;
    const items: ContextMenuItem[] = [
      ...(onReply ? [{ id: "reply", label: "Reply" }] : []),
      ...(reaction.interactive
        ? [
            {
              id: "react",
              label: "React",
              children: MESSAGE_QUICK_REACTIONS.map((emoji) => ({
                id: `react:${emoji}`,
                label: emoji,
                checked: reaction.mine === emoji,
              })),
            },
          ]
        : []),
      ...(copyText ? [{ id: "copy", label: "Copy", separatorBefore: true }] : []),
      { id: "select", label: "Select text" },
      ...(onEdit ? [{ id: "edit", label: "Edit", separatorBefore: true }] : []),
    ];
    const action = await api.contextMenu.show(items, { x: event.clientX, y: event.clientY });
    if (action === "reply") onReply?.();
    if (action === "edit") onEdit?.();
    if (action === "copy") void writeTextToClipboard(copyText, "text");
    if (action === "select") {
      const text = bubble.querySelector("[data-thread-find-text]") ?? bubble;
      window.getSelection()?.selectAllChildren(text);
    }
    if (action?.startsWith("react:")) reaction.choose(action.slice("react:".length));
  };
  return {
    onMouseDownCapture,
    onContextMenu: (event: MouseEvent<HTMLElement>) => void onContextMenu(event),
  };
}
