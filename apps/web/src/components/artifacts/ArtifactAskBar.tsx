import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { artifactAskLine, deriveArtifactAsk } from "@t3tools/client-runtime/state/artifact-ask";
import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  type ArtifactReference,
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type MessageId,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { type ArtifactAskPick, artifactAskMessage } from "@t3tools/shared/artifactAsk";
import { artifactPointLabel } from "@t3tools/shared/artifactPoint";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import { ArrowUpIcon, MousePointerClickIcon, XIcon } from "lucide-react";
import { type Ref, useEffect, useEffectEvent, useState } from "react";

import { answerInPlace } from "~/lib/answeredInPlace";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { newMessageId, randomUUID } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { useProject, useQuietThreadShell, useThreadProjection } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { useUiStateStore } from "~/uiStateStore";

import { BotAvatar } from "../bots/BotAvatar";
import { useBotRow } from "../bots/useBotRow";
import { useSettledStep } from "../chat/pill/useTurn";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { Toggle } from "../ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export interface ArtifactAskTarget {
  readonly bot: BotRow;
  readonly thread: EnvironmentThreadShell;
}

/** The bot that keeps the artifact and its main conversation; null when it cannot be written to. */
export function useArtifactAskTarget(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): ArtifactAskTarget | null {
  const bot = useBotRow(
    useProject(projectId === null ? null : scopeProjectRef(environmentId, projectId)),
  );
  const thread = useQuietThreadShell(
    bot === null || bot.mainThreadId === null
      ? null
      : scopeThreadRef(environmentId, bot.mainThreadId),
  );
  const allowed = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  return allowed && bot !== null && thread?.archivedAt === null ? { bot, thread } : null;
}

/** A draft for the bot and the message it last answered here; kept while the page changes under it. */
export function useArtifactAsk() {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [asked, setAsked] = useState<MessageId | null>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  const send = async (
    { bot, thread }: ArtifactAskTarget,
    artifact: ArtifactReference,
    pick: ArtifactAskPick | null,
  ): Promise<boolean> => {
    if (text.trim() === "" || sending) return false;
    const messageId = newMessageId();
    const message = artifactAskMessage({
      artifact,
      pick,
      elementContextId: toKindScopedComposerContextId("element", randomUUID()),
      text,
    });
    setSending(true);
    setText("");
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: { messageId, role: "user", attachments: [], ...message },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode: "queue",
      },
    });
    setSending(false);
    if (result._tag === "Success") {
      setAsked(messageId);
      return true;
    }
    // Words written since then stay; the ones that were not sent come back before them.
    setText((current) => (current === "" ? text : `${text}\n${current}`));
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: `Could not send to ${bot.name}`,
      description: error instanceof Error ? error.message : undefined,
    });
    return false;
  };

  return { text, setText, sending, asked, dismiss: () => setAsked(null), send };
}

export type ArtifactAsk = ReturnType<typeof useArtifactAsk>;

/** What the bot says to the last message from here: that it is on it, then its reply. */
function AskAnswer(props: {
  readonly target: ArtifactAskTarget;
  readonly messageId: MessageId;
  readonly onOpen: () => void;
  readonly onDismiss: () => void;
}) {
  const { bot, thread } = props.target;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const visit = useAtomCommand(threadEnvironment.visit, { reportFailure: false });
  const markVisited = useUiStateStore((store) => store.markThreadVisited);
  const state = deriveArtifactAsk({
    projection: useThreadProjection(threadRef)?.projection ?? null,
    messageId: props.messageId,
    needsYou: bot.waiting?.threadId === thread.id,
  });
  const working = state.phase === "working";
  const step = useSettledStep(state.runId ?? "", working ? state.step : null);
  const line = artifactAskLine(state, { name: bot.name, step });
  const { environmentId, id: threadId } = thread;
  const { runId } = state;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the app-wide notifier that this turn's reply shows here
  useEffect(
    () => (runId === null ? undefined : answerInPlace({ environmentId, threadId }, runId)),
    [environmentId, threadId, runId],
  );
  const readAt = state.phase === "replied" ? state.completedAt : null;
  const read = useEffectEvent((visitedAt: string) => {
    markVisited(scopedThreadKey(threadRef), visitedAt);
    void visit({ environmentId, input: { threadId, visitedAt } });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a reply is read once it shows in a window someone looks at, and nothing the bot says after it
  useEffect(() => {
    if (readAt === null) return;
    let done = false;
    const readIfSeen = () => {
      const { visible, focused } = getDocumentActivity();
      if (done || !visible || !focused) return;
      done = true;
      read(readAt);
    };
    readIfSeen();
    return subscribeDocumentActivity(readIfSeen);
  }, [readAt]);
  return (
    <div className="flex max-w-full items-start self-start rounded-2xl rounded-bl-md bg-message-reply text-message-foreground text-sm transition-[translate,opacity] duration-150 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
      <button
        type="button"
        aria-label={`${line} Open the conversation with ${bot.name}`}
        className="min-w-0 cursor-pointer rounded-[inherit] py-2 ps-3.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={props.onOpen}
      >
        <span
          aria-live="polite"
          className={
            state.phase === "replied"
              ? "line-clamp-4 wrap-break-word"
              : "block truncate text-muted-foreground"
          }
        >
          {line}
        </span>
      </button>
      <div className="p-1.5">
        <Button variant="ghost-muted" size="icon-xs" aria-label="Dismiss" onClick={props.onDismiss}>
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

/** Talk to the bot about the page it sits under. Docked, so nothing covers the page. */
export function ArtifactAskBar({
  inputRef,
  ...props
}: {
  readonly target: ArtifactAskTarget;
  readonly ask: ArtifactAsk;
  readonly artifact: ArtifactReference;
  /** The conversation is on screen beside the page, so its reply shows there. */
  readonly beside: boolean;
  readonly canPoint: boolean;
  readonly pointing: boolean;
  readonly onPointingChange: (pointing: boolean) => void;
  readonly pick: ArtifactAskPick | null;
  readonly onClearPick: () => void;
  readonly onSent: () => void;
  readonly onOpenConversation: () => void;
  readonly inputRef: Ref<HTMLTextAreaElement>;
}) {
  const { target, ask, pick, pointing } = props;
  const { bot } = target;
  const send = async () => {
    if (await ask.send(target, props.artifact, pick)) props.onSent();
  };
  return (
    <div className="shrink-0 border-border/60 border-t bg-background px-3 py-2.5">
      <div className="mx-auto flex w-full max-w-2xl items-end gap-2">
        <div className="flex h-10 shrink-0 items-center">
          <BotAvatar
            avatar={bot.avatar}
            name={bot.name}
            status={bot.status === "hatching" ? "idle" : bot.status}
            size={32}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {ask.asked !== null && !props.beside ? (
            <AskAnswer
              key={ask.asked}
              target={target}
              messageId={ask.asked}
              onOpen={props.onOpenConversation}
              onDismiss={ask.dismiss}
            />
          ) : null}
          <div className="rounded-3xl border border-input bg-background transition-colors focus-within:border-ring dark:bg-input/32 [&_button]:rounded-full">
            {pick !== null ? (
              <div className="flex min-w-0 items-center gap-1.5 ps-3.5 pe-1.5 pt-1.5 text-muted-foreground text-xs">
                <MousePointerClickIcon className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{artifactPointLabel(pick.element)}</span>
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label="Remove what you pointed at"
                  onClick={props.onClearPick}
                >
                  <XIcon />
                </Button>
              </div>
            ) : null}
            <div className="flex items-end gap-1 p-1">
              <div className="min-w-0 flex-1 [&_textarea]:block">
                <Textarea
                  ref={inputRef}
                  unstyled
                  size="line"
                  rows={1}
                  value={ask.text}
                  placeholder={
                    pick !== null
                      ? "What should change here?"
                      : pointing
                        ? "Click the part you mean"
                        : `Ask ${bot.name} about this page`
                  }
                  aria-label={`Ask ${bot.name} about this page`}
                  onChange={(event) => ask.setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && (pick !== null || pointing)) {
                      event.preventDefault();
                      event.stopPropagation();
                      if (pick !== null) props.onClearPick();
                      else props.onPointingChange(false);
                    } else if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                />
              </div>
              {props.canPoint ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toggle
                        variant="ghost"
                        size="default"
                        aria-label="Point at something"
                        pressed={pointing}
                        onPressedChange={props.onPointingChange}
                      />
                    }
                  >
                    <MousePointerClickIcon />
                  </TooltipTrigger>
                  <TooltipPopup side="top">Point at something</TooltipPopup>
                </Tooltip>
              ) : null}
              {ask.text.trim() !== "" ? (
                <Button
                  size="icon"
                  aria-label={`Send to ${bot.name}`}
                  disabled={ask.sending}
                  onClick={() => void send()}
                >
                  <ArrowUpIcon />
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Whether the viewer sits beside the conversation its messages go to. */
export const isBesideTarget = (
  target: ArtifactAskTarget,
  threadRef: ScopedThreadRef | undefined,
): boolean =>
  threadRef?.environmentId === target.thread.environmentId &&
  threadRef.threadId === target.thread.id;
