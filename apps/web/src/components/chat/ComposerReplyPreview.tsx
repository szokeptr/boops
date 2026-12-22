import type { AssistantCitation } from "@t3tools/contracts";
import { citationExcerpt } from "@t3tools/shared/assistantCitations";
import { XIcon } from "lucide-react";

import { textDirection } from "~/textDirection";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** The message a draft answers, docked above the input: who said it, one line of it, and a way out. */
export function ComposerReplyPreview(props: {
  readonly citation: AssistantCitation;
  /** "You", or the bot's name. */
  readonly author: string;
  readonly accentColor: string | null;
  readonly onReveal: () => void;
  readonly onCancel: () => void;
}) {
  const excerpt = citationExcerpt(props.citation);
  return (
    <div
      role="group"
      aria-label={`Replying to ${props.author}`}
      className="flex items-center gap-1 ps-3 pe-2 pt-2 transition-[opacity,translate] duration-150 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
      data-composer-reply={props.citation.messageId}
    >
      <button
        type="button"
        aria-label={`Show the message: ${excerpt}`}
        className="flex min-w-0 flex-1 cursor-pointer items-stretch gap-2.5 rounded-lg p-1 text-start text-sm leading-snug outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={props.onReveal}
      >
        <span
          aria-hidden
          className="w-[3px] shrink-0 rounded-full bg-primary"
          style={props.accentColor ? { backgroundColor: props.accentColor } : undefined}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-foreground">
            Reply to {props.author}
          </span>
          <span
            className="block truncate text-muted-foreground"
            dir={textDirection(props.citation.text)}
          >
            {excerpt}
          </span>
        </span>
      </button>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              aria-label="Cancel reply"
              onClick={props.onCancel}
            />
          }
        >
          <XIcon />
        </TooltipTrigger>
        <TooltipPopup side="top">Cancel reply (Esc)</TooltipPopup>
      </Tooltip>
    </div>
  );
}
