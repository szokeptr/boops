import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import type {
  AssistantCitation,
  ResponseContextRecord,
  ScopedThreadRef,
  TurnItemId,
} from "@t3tools/contracts";
import {
  collectAssistantCitations,
  messageReplyCitation,
} from "@t3tools/shared/assistantCitations";

import { responseContextRecord } from "../../lib/composerContextRecords";
import type { ChatMessage } from "../../types";

export interface ReplyableMessage {
  readonly message: ChatMessage;
  /** Absent until the server has the message, so a message on its way out cannot be replied to. */
  readonly itemId: TurnItemId | undefined;
}

/** Only the bot's words and the user's own; guests, other bots and routines speak for someone else. */
export function canReplyToMessage({ message, itemId }: ReplyableMessage): boolean {
  if (itemId === undefined || message.streaming || message.text.trim() === "") return false;
  if (message.role === "assistant") return true;
  return message.role === "user" && resolveUserMessagePresentation(message).attribution === null;
}

/** What the draft remembers about the message it answers; null when there is nothing to quote. */
export function messageReplyRecord(
  target: ReplyableMessage,
  threadRef: ScopedThreadRef,
): ResponseContextRecord | null {
  if (!canReplyToMessage(target) || target.itemId === undefined) return null;
  const { message, itemId } = target;
  const own = message.role === "user";
  const citation = messageReplyCitation({
    environmentId: threadRef.environmentId,
    threadId: threadRef.threadId,
    messageId: message.id,
    markdown: own ? resolveUserMessagePresentation(message).text : message.text,
    ...(own ? { role: "user" as const } : {}),
  });
  return citation === null ? null : responseContextRecord({ citation, itemId, subagents: [] });
}

/**
 * Steps the reply through the conversation: back from the newest message, forward past it to no
 * reply. `undefined` means the step goes nowhere.
 */
export function stepMessageReply(
  messages: ReadonlyArray<ReplyableMessage>,
  currentMessageId: string | null,
  direction: "older" | "newer",
): ReplyableMessage | null | undefined {
  const replyable = messages.filter(canReplyToMessage);
  const current =
    currentMessageId === null
      ? -1
      : replyable.findIndex(({ message }) => message.id === currentMessageId);
  if (current === -1) return direction === "older" ? replyable.at(-1) : undefined;
  if (direction === "older") return replyable[current - 1];
  return replyable[current + 1] ?? null;
}

/** Brings a message on screen when it is mounted; one the list has unmounted stays where it is. */
export function revealTimelineMessage(messageId: string): void {
  document
    .querySelector(`[data-message-id="${CSS.escape(messageId)}"]`)
    ?.scrollIntoView({ block: "nearest" });
}

/** Lets the composer move its reply through the messages only the timeline holds. */
export interface ReplyStepper {
  readonly step: (direction: "older" | "newer") => ResponseContextRecord | null | undefined;
}

/** The quotes a message opens with, and the text that answers them. */
export function splitLeadingQuotes(text: string): {
  readonly quotes: ReadonlyArray<{ readonly citation: AssistantCitation; readonly source: string }>;
  readonly text: string;
} {
  const quotes: Array<{ citation: AssistantCitation; source: string }> = [];
  let cursor = 0;
  for (const match of collectAssistantCitations(text)) {
    // A quote with a comment reads as its own passage, so it stays in the text.
    if (match.citation.comment !== undefined || text.slice(cursor, match.start).trim() !== "") {
      break;
    }
    quotes.push({ citation: match.citation, source: match.source });
    cursor = match.end;
  }
  return quotes.length === 0 ? { quotes, text } : { quotes, text: text.slice(cursor).trimStart() };
}
