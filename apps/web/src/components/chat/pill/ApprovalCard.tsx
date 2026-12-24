import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { ComponentProps } from "react";

import type { PendingApproval } from "../../../session-logic";
import ChatMarkdown from "../../ChatMarkdown";
import { InlineButton } from "../../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { ComposerPendingApprovalActions } from "../ComposerPendingApprovalActions";

const APPROVAL_ASK: Record<PendingApproval["requestKind"], string> = {
  command: "wants to run a command",
  "file-change": "wants to change files",
  "file-read": "wants to read a file",
  permission: "needs your permission",
  "mcp-elicitation": "is asking you",
};

const DETAIL_LABEL: Record<PendingApproval["requestKind"], string> = {
  command: "Command",
  "file-change": "File change",
  "file-read": "File to read",
  permission: "Permission request",
  "mcp-elicitation": "Request",
};

/** "Scout wants to run a command in Terminal". */
export const approvalTitle = (approval: PendingApproval, name: string) =>
  `${name} ${APPROVAL_ASK[approval.requestKind]}${approval.appName ? ` in ${approval.appName}` : ""}`;

/** What an approval is about and its answers, for the pill's card. */
export function ApprovalCard(props: {
  readonly approval: PendingApproval;
  readonly name: string;
  readonly cwd: string | undefined;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly disabled: boolean;
  readonly isResponding: boolean;
  readonly onRespond: ComponentProps<typeof ComposerPendingApprovalActions>["onRespondToApproval"];
}) {
  const { approval, name } = props;
  const canRespond = approval.responseCapability === "live";
  return (
    <div
      role="group"
      aria-label={approvalTitle(approval, name)}
      data-v2-item-type="approval_request"
      className="flex flex-col gap-2.5 p-2 pb-1 text-sm"
    >
      {approval.reason ? (
        <p className="select-text text-foreground/80 text-pretty wrap-anywhere">
          {approval.reason}
        </p>
      ) : null}
      {approval.detail ? (
        <div
          aria-label={DETAIL_LABEL[approval.requestKind]}
          className="max-h-[min(15rem,35dvh)] min-w-0 select-text overflow-auto rounded-lg wrap-anywhere [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          data-approval-detail="complete"
          tabIndex={0}
        >
          {/* A tool's question to the user is prose, such as a bot's brief for a new bot. */}
          {approval.requestKind === "mcp-elicitation" ? (
            <ChatMarkdown text={approval.detail} cwd={props.cwd} threadRef={props.threadRef} />
          ) : (
            <pre className="whitespace-pre-wrap bg-foreground/6 px-3 py-2 font-mono text-xs leading-5 wrap-anywhere">
              {approval.detail}
            </pre>
          )}
        </div>
      ) : null}
      {canRespond ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <ComposerPendingApprovalActions
            presentation="card"
            requestId={approval.requestId}
            disabled={props.disabled}
            isResponding={props.isResponding}
            canRespond
            options={approval.options}
            onRespondToApproval={props.onRespond}
          />
        </div>
      ) : (
        <p className="text-warning-foreground">
          This request can no longer be answered. Stop {name} and ask again.
        </p>
      )}
      {approval.fullAccessOverride ? (
        <Popover>
          <PopoverTrigger openOnHover render={<InlineButton tone="muted" className="self-start" />}>
            {FULL_ACCESS_OVERRIDE_QUESTION}
          </PopoverTrigger>
          <PopoverPopup
            aria-label={FULL_ACCESS_OVERRIDE_QUESTION}
            tooltipStyle
            side="top"
            className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
          >
            {fullAccessOverrideExplanation(approval.fullAccessOverride)}
          </PopoverPopup>
        </Popover>
      ) : null}
    </div>
  );
}
