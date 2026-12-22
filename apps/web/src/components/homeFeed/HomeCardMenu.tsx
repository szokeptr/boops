import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { AlarmClockIcon, EllipsisIcon, MessageCircleIcon, XIcon } from "lucide-react";

import type { HomeFeedEntry } from "~/state/homeFeed";

import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { HomeCardActions } from "./homeCards";
import { SnoozeItems } from "./homeFeedActions";

/** Snooze, dismiss, or open the bot's conversation. */
export function HomeCardMenu(props: {
  readonly entry: HomeFeedEntry;
  readonly bot: BotRow | null;
  readonly actions: HomeCardActions;
}) {
  const { entry, bot, actions } = props;
  if (!entry.canAct && bot === null) return null;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={`Actions for ${entry.card.content.title}`}
          />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {entry.canAct ? (
          <>
            <MenuSub>
              <MenuSubTrigger>
                <AlarmClockIcon />
                Snooze
              </MenuSubTrigger>
              <MenuSubPopup>
                <SnoozeItems entry={entry} hide={actions.hide} />
              </MenuSubPopup>
            </MenuSub>
            <MenuItem onClick={() => void actions.hide(entry, { type: "dismiss" }, "Dismissed")}>
              <XIcon />
              Dismiss
            </MenuItem>
          </>
        ) : null}
        {entry.canAct && bot !== null ? <MenuSeparator /> : null}
        {bot !== null ? (
          <MenuItem onClick={() => void actions.openBot(bot)}>
            <MessageCircleIcon />
            Open conversation
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

/** A row's hover actions: put it off, clear it away, or the rest. */
export function HomeRowActions(props: {
  readonly entry: HomeFeedEntry;
  readonly bot: BotRow | null;
  readonly actions: HomeCardActions;
}) {
  const { entry, actions } = props;
  return (
    <div className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
      {entry.canAct ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={`Dismiss ${entry.card.content.title}`}
                onClick={() => void actions.hide(entry, { type: "dismiss" }, "Dismissed")}
              />
            }
          >
            <XIcon />
          </TooltipTrigger>
          <TooltipPopup side="top">Dismiss</TooltipPopup>
        </Tooltip>
      ) : null}
      <HomeCardMenu {...props} />
    </div>
  );
}
