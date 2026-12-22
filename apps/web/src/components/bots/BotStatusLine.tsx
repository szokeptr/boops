import type { BotRow } from "@t3tools/client-runtime/state/bot-list";

import { RelativeTime } from "../RelativeTime";
import { BotStatusLabel } from "./BotStatusLabel";
import { useLastActivityAt } from "./useBotRow";

/** What the bot is doing now, or when it last did something. */
export function BotStatusLine(props: { readonly row: BotRow }) {
  const { row } = props;
  return row.status === "working" || row.status === "needs-you" ? (
    <BotStatusLabel status={row.status} />
  ) : row.status === "hatching" ? (
    "Hatching"
  ) : (
    <LastActive row={row} />
  );
}

/** The row's own time follows the main conversation alone, and the others show beside it. */
function LastActive({ row }: { readonly row: BotRow }) {
  return (
    <>
      Active <RelativeTime timestamp={useLastActivityAt(row)} />
    </>
  );
}

export const botRowAvatarStatus = (row: BotRow) =>
  row.status === "hatching"
    ? ({ status: "idle", hatchStage: "egg" } as const)
    : ({ status: row.status } as const);
