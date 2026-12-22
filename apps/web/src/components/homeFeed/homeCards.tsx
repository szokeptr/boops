import type { BotRow } from "@t3tools/client-runtime/state/bot-list";

import { useRelativeTimeState } from "~/hooks/useRelativeTimeState";

import type { HomeFeedUpdateActions } from "./homeFeedActions";

export interface HomeCardActions extends HomeFeedUpdateActions {
  readonly openBot: (row: BotRow) => unknown;
}

/** A card's age for its byline: "now" under a minute, then "5m", "3h", "2d". */
export function CardAge(props: { readonly timestamp: string }) {
  const relative = useRelativeTimeState(props.timestamp);
  if (relative.status !== "relative") return null;
  return relative.value === "just now" ? "now" : relative.value;
}
