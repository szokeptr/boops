import type { BotRow } from "@t3tools/client-runtime/state/bot-list";

import { RelativeTime } from "../RelativeTime";
import { BotStatusLabel } from "./BotStatusLabel";

/** What the bot is doing now, or when it last did something. */
export function BotStatusLine(props: { readonly row: BotRow }) {
  const { row } = props;
  return row.status === "working" || row.status === "needs-you" ? (
    <BotStatusLabel status={row.status} />
  ) : row.status === "hatching" ? (
    "Hatching"
  ) : (
    <>
      Active <RelativeTime timestamp={row.lastActivityAt} />
    </>
  );
}

export const botRowAvatarStatus = (row: BotRow) =>
  row.status === "hatching"
    ? ({ status: "idle", hatchStage: "egg" } as const)
    : ({ status: row.status } as const);
