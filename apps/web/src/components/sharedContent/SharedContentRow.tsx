import { sharedRowText } from "@t3tools/client-runtime/state/shared-content";
import { faviconUrlForOrigin } from "@t3tools/shared/favicon";
import { GlobeIcon, MessageSquareIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";
import { PierreEntryIcon } from "../chat/PierreEntryIcon";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { SharedRowItem } from "./sharedMedia";

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

const ROW_TARGET_CLASS =
  "flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-start outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";

/** A shared file or link: open it, or go to the message it came from. */
export function SharedContentRow(props: {
  readonly item: SharedRowItem;
  readonly botName: string;
  readonly onOpenFile: () => void;
  readonly onShowInConversation: () => void;
}) {
  const { item } = props;
  const { body } = item;
  const { resolvedTheme } = useTheme();
  const { title, detail } = sharedRowText(item, props.botName);
  const content = (
    <>
      {body.kind === "link" ? (
        <LinkIcon url={body.url} />
      ) : (
        <span className={ICON_TILE_CLASS}>
          <PierreEntryIcon pathValue={body.name} kind="file" theme={resolvedTheme} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-sm">{title}</span>
        <span className="block truncate text-muted-foreground text-xs">{detail}</span>
      </span>
    </>
  );
  return (
    <li className="group/row relative flex min-w-0 list-none items-center gap-2 rounded-xl p-2 transition-colors hover:bg-accent/60">
      {body.kind === "link" ? (
        <a href={body.url} target="_blank" rel="noopener noreferrer" className={ROW_TARGET_CLASS}>
          {content}
        </a>
      ) : (
        <button type="button" onClick={props.onOpenFile} className={ROW_TARGET_CLASS}>
          {content}
        </button>
      )}
      <ShowInConversation onClick={props.onShowInConversation} />
      <time
        dateTime={item.sharedAt}
        className="shrink-0 pe-1 text-end text-muted-foreground text-xs tabular-nums"
      >
        {dayFormat.format(new Date(item.sharedAt))}
      </time>
    </li>
  );
}

function ShowInConversation(props: { readonly onClick: () => void }): ReactNode {
  return (
    // Over the row's own target; touch screens have no hover to bring it out.
    <span className="relative z-1 shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label="Show in conversation"
              onClick={props.onClick}
            >
              <MessageSquareIcon />
            </Button>
          }
        />
        <TooltipPopup>Show in conversation</TooltipPopup>
      </Tooltip>
    </span>
  );
}

const ICON_TILE_CLASS =
  "flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground/5";

const hostsWithoutIcon = new Set<string>();

function LinkIcon(props: { readonly url: string }) {
  const { host } = new URL(props.url);
  const [failed, setFailed] = useState(() => hostsWithoutIcon.has(host));
  const src = failed ? null : faviconUrlForOrigin(props.url);
  if (src === null) {
    return (
      <span className={ICON_TILE_CLASS}>
        <GlobeIcon aria-hidden className="size-4.5 text-muted-foreground" />
      </span>
    );
  }
  return (
    // Sites draw their icons for a white tab, so a dark one would vanish on a dark tile.
    <span className={cn(ICON_TILE_CLASS, "bg-white ring-1 ring-border ring-inset")}>
      <img
        src={src}
        alt=""
        loading="lazy"
        draggable={false}
        className="size-5 rounded-sm"
        onError={() => {
          hostsWithoutIcon.add(host);
          setFailed(true);
        }}
      />
    </span>
  );
}
