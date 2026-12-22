import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { furLookFor } from "@t3tools/shared/furAvatar";
import type { CSSProperties } from "react";

/** The bot's own colour, for whatever is selected or tinted in its name. */
export const coatStyle = (row: Pick<BotRow, "avatar" | "name">) =>
  ({ "--bot-coat": furLookFor(row.avatar, row.name).coat }) as CSSProperties;

export function botRowLabel(row: BotRow, waiting: number): string {
  const status =
    waiting > 0
      ? `${waiting} waiting for you`
      : row.status === "needs-you"
        ? "needs you"
        : row.status === "working"
          ? "working"
          : null;
  const madeBy = row.madeBy === null ? null : `made by ${row.madeBy}`;
  return [row.name, madeBy, status, row.unread ? "unread" : null, row.lastMessagePreview]
    .filter((part) => part !== null)
    .join(", ");
}
