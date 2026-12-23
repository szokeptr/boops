import type { MessageId } from "@t3tools/contracts";
import { type ReactNode, use, useState } from "react";

import { AssistantCitationSource } from "./AssistantCitationSource";
import { foldsMessage } from "./citationProcedure";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";

/** The folded message a jump is looking for in this row, whose fold then opens once. */
export function useCitedInFold(row: TimelineRow, open: () => void): string | null {
  const { citationRequest } = use(TimelineRowCtx);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (citationRequest === null || !foldsMessage(row, citationRequest.citation.messageId)) {
    return null;
  }
  if (openedFor !== citationRequest.key) {
    setOpenedFor(citationRequest.key);
    open();
  }
  return citationRequest.citation.messageId;
}

/** A message shown inside another row, which a jump can land on. */
export function FoldedMessage(props: {
  readonly messageId: MessageId;
  readonly rowId: string;
  readonly children: ReactNode;
}) {
  const ctx = use(TimelineRowCtx);
  return (
    <AssistantCitationSource
      own
      messageId={props.messageId}
      itemKey={props.rowId}
      request={ctx.citationRequest}
      listRef={ctx.listRef}
    >
      {props.children}
    </AssistantCitationSource>
  );
}
