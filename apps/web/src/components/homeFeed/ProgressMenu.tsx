import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  progressConversationId,
  type ProgressEntry,
  progressLink,
  progressThreadId,
} from "@t3tools/client-runtime/state/progress";
import type { ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRightIcon, EllipsisIcon, EyeOffIcon, MessageCircleIcon } from "lucide-react";

import { useHideProgress } from "~/state/progress";

import { useOpenBot } from "../bots/useBotRoster";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

/** Watch the work, open its conversation, or take it off the list. */
export function ProgressMenu(props: {
  readonly entry: ProgressEntry;
  /** Null on the bot's own page, where its conversation is open. */
  readonly bot: BotRow | null;
  readonly openConversationId?: ThreadId | null | undefined;
}) {
  const { entry, bot } = props;
  const { environmentId, item } = entry;
  const navigate = useNavigate();
  const openBot = useOpenBot();
  const hide = useHideProgress();
  const threadId = progressThreadId(item);
  const link = progressLink(item);
  const conversationId = bot ? progressConversationId(item, bot) : props.openConversationId;
  const opensWork = threadId !== null && threadId !== conversationId;
  if (!opensWork && link === null && bot === null && !entry.canAct) return null;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost-muted" size="icon-sm" aria-label={`Actions for ${item.title}`} />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {opensWork ? (
          <MenuItem
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: { environmentId, threadId },
              })
            }
          >
            <ArrowUpRightIcon />
            Watch it work
          </MenuItem>
        ) : null}
        {link !== null ? (
          <MenuItem render={<a href={link} target="_blank" rel="noreferrer" />}>
            <ArrowUpRightIcon />
            Watch it work
          </MenuItem>
        ) : null}
        {bot !== null ? (
          <MenuItem onClick={() => void openBot(bot)}>
            <MessageCircleIcon />
            Open conversation
          </MenuItem>
        ) : null}
        {entry.canAct ? (
          <MenuItem onClick={() => void hide(entry)}>
            <EyeOffIcon />
            Hide
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
