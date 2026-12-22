import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
} from "@t3tools/client-runtime/state/thread-requests";
import { ShieldIcon } from "lucide-react";
import { memo, use } from "react";
import ChatMarkdown from "../ChatMarkdown";
import { type PendingApproval } from "../../session-logic";
import { cn } from "../../lib/utils";
import { BotTint } from "../homeFeed/HomeAskCard";
import { InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { ToolActivityIconView, type WorkEntryIconName } from "./TimelineToolActivityIcon";
import { TimelineRowCtx } from "./timelineRowContext";
import { MESSAGE_HEADING_LEVEL } from "./TimelineRowParts";
import { WorkLogRow } from "./WorkLog";

const APPROVAL_PRESENTATION = {
  command: { icon: "terminal", label: "Command approval", detailLabel: "Command" },
  "file-change": { icon: "square-pen", label: "File change approval", detailLabel: "File change" },
  "file-read": { icon: "eye", label: "File read approval", detailLabel: "File to read" },
  permission: {
    icon: "wrench",
    label: "App permission approval",
    detailLabel: "Permission request",
  },
  "mcp-elicitation": {
    icon: "hammer",
    label: "Approval request",
    detailLabel: "Request",
  },
} satisfies Record<
  PendingApproval["requestKind"],
  { icon: WorkEntryIconName; label: string; detailLabel: string }
>;

const APPROVAL_ASK: Record<PendingApproval["requestKind"], string> = {
  command: "wants to run a command",
  "file-change": "wants to change files",
  "file-read": "wants to read a file",
  permission: "needs your permission",
  "mcp-elicitation": "is asking you",
};

/** A bot's own conversation: it stops and asks, in its colour, with the answer right there. */
function ApprovalCard({ approval }: { readonly approval: PendingApproval }) {
  const ctx = use(TimelineRowCtx);
  const { onRespondToApproval } = ctx;
  const presentation = APPROVAL_PRESENTATION[approval.requestKind];
  const canRespond = approval.responseCapability === "live";
  const prose = approval.requestKind === "mcp-elicitation";
  return (
    <div
      role="group"
      aria-label={presentation.label}
      data-v2-item-type="approval_request"
      className="relative isolate w-fit min-w-72 max-w-[85%] overflow-hidden rounded-2xl bg-card p-4 text-card-foreground"
    >
      <BotTint bot={ctx.typingBot} />
      <div className="relative flex flex-col gap-3">
        <div>
          <p className="font-semibold text-base leading-snug">
            {ctx.assistantName} {APPROVAL_ASK[approval.requestKind]}
            {approval.appName ? ` in ${approval.appName}` : ""}
          </p>
          {approval.reason ? (
            <p className="mt-1 select-text text-foreground/75 text-sm wrap-anywhere">
              {approval.reason}
            </p>
          ) : null}
        </div>
        {approval.detail ? (
          <div
            aria-label={presentation.detailLabel}
            className={cn(
              "max-h-60 min-w-0 select-text overflow-auto text-sm wrap-anywhere [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              !prose &&
                "whitespace-pre-wrap rounded-lg bg-foreground/6 px-3 py-2 font-mono text-xs leading-5",
            )}
            data-approval-detail="complete"
            tabIndex={0}
          >
            {prose ? (
              <ChatMarkdown
                text={approval.detail}
                cwd={ctx.markdownCwd}
                threadRef={ctx.threadRef ?? undefined}
                headingLevelOffset={MESSAGE_HEADING_LEVEL}
              />
            ) : (
              approval.detail
            )}
          </div>
        ) : null}
        {!canRespond ? (
          <p className="text-sm text-warning-foreground">
            This request can no longer be answered. Stop {ctx.assistantName} and ask again.
          </p>
        ) : onRespondToApproval ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <ComposerPendingApprovalActions
              presentation="card"
              requestId={approval.requestId}
              disabled={!ctx.canOperateThread}
              isResponding={ctx.respondingRequestIds.includes(approval.requestId)}
              canRespond={canRespond}
              options={approval.options}
              onRespondToApproval={onRespondToApproval}
            />
          </div>
        ) : null}
        {approval.fullAccessOverride ? (
          <FullAccessNote override={approval.fullAccessOverride} />
        ) : null}
      </div>
    </div>
  );
}

function FullAccessNote(props: {
  readonly override: NonNullable<PendingApproval["fullAccessOverride"]>;
}) {
  return (
    <Popover>
      <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
        {FULL_ACCESS_OVERRIDE_QUESTION}
      </PopoverTrigger>
      <PopoverPopup
        aria-label={FULL_ACCESS_OVERRIDE_QUESTION}
        tooltipStyle
        side="top"
        className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
      >
        {fullAccessOverrideExplanation(props.override)}
      </PopoverPopup>
    </Popover>
  );
}

export const TimelinePendingApprovalRow = memo(function TimelinePendingApprovalRow({
  approval,
}: {
  approval: PendingApproval;
}) {
  const ctx = use(TimelineRowCtx);
  const { respondingRequestIds, canOperateThread, onRespondToApproval, markdownCwd, threadRef } =
    ctx;
  if (ctx.directMessage) return <ApprovalCard approval={approval} />;
  const presentation = APPROVAL_PRESENTATION[approval.requestKind];
  const canRespond = approval.responseCapability === "live";
  return (
    <WorkLogRow
      role="group"
      aria-label={presentation.label}
      data-v2-item-type="approval_request"
      wrapLabel
      icon={
        <ToolActivityIconView
          icon={undefined}
          fallbackName={presentation.icon}
          className="block size-4 shrink-0 stroke-2 text-icon-muted"
          muted
        />
      }
      label={
        // A tool's question to the user is prose, such as a bot's brief for a new bot.
        approval.requestKind === "mcp-elicitation" && approval.detail ? (
          <div
            aria-label={presentation.detailLabel}
            className="block max-h-80 min-w-0 overflow-auto text-sm text-foreground select-text! wrap-anywhere [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
            data-approval-detail="complete"
            tabIndex={0}
          >
            <ChatMarkdown
              text={approval.detail}
              cwd={markdownCwd}
              threadRef={threadRef ?? undefined}
              headingLevelOffset={MESSAGE_HEADING_LEVEL}
            />
          </div>
        ) : (
          <code
            aria-label={presentation.detailLabel}
            className="block max-h-40 min-w-0 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-foreground select-text! wrap-anywhere [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
            data-approval-detail="complete"
            tabIndex={0}
          >
            {approval.detail || presentation.label}
          </code>
        )
      }
    >
      <div className="ms-7.5 flex min-w-0 flex-col gap-1 pb-1 text-xs">
        {approval.appName ? (
          <span className="text-muted-foreground wrap-anywhere">{approval.appName}</span>
        ) : null}
        {approval.reason ? (
          <span className="text-muted-foreground select-text wrap-anywhere">{approval.reason}</span>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {canRespond ? (
            <>
              <span className="inline-flex items-center gap-1 text-warning">
                <ShieldIcon aria-hidden className="size-3 shrink-0" />
                Waiting for approval
              </span>
              {onRespondToApproval ? (
                <>
                  <span aria-hidden className="text-muted-foreground">
                    ·
                  </span>
                  <ComposerPendingApprovalActions
                    presentation="inline"
                    requestId={approval.requestId}
                    disabled={!canOperateThread}
                    isResponding={respondingRequestIds.includes(approval.requestId)}
                    canRespond={canRespond}
                    options={approval.options}
                    onRespondToApproval={onRespondToApproval}
                  />
                </>
              ) : null}
            </>
          ) : (
            <span className="text-warning">
              Provider process is gone. Interrupt or restart the run to respond.
            </span>
          )}
          {approval.fullAccessOverride ? (
            <FullAccessNote override={approval.fullAccessOverride} />
          ) : null}
        </div>
      </div>
    </WorkLogRow>
  );
});
