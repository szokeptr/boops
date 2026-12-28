import {
  CommandId,
  MessageId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  type EnvironmentId,
} from "@t3tools/contracts";

import type { QueuedThreadMessage } from "../../state/thread-outbox-model";
import { type BotDeliveryState, resolveBotDelivery } from "../shortcuts/botMessageIntents";
import { type IncomingShareDraft, selectIncomingShareAttachments } from "./incoming-share-model";

export type IncomingShareDelivery =
  | {
      readonly _tag: "send";
      readonly message: QueuedThreadMessage;
      readonly notice: string | null;
      readonly warnings: ReadonlyArray<string>;
    }
  /** The app asks which bot instead. */
  | { readonly _tag: "ask"; readonly reason: "bot-gone" | "nothing-to-send" };

/** The message a share addressed to a bot becomes. */
export function planIncomingShareDelivery(
  share: IncomingShareDraft & Required<Pick<IncomingShareDraft, "recipient">>,
  state: BotDeliveryState & {
    /** The server's upload limit; null takes images only, undefined is not known offline. */
    readonly maxFileBytes: (environmentId: EnvironmentId) => number | null | undefined;
  },
): IncomingShareDelivery {
  const { recipient } = share;
  const delivery = resolveBotDelivery(recipient, recipient.botName, state);
  // iOS can suggest a bot archived or deleted since the app last ran.
  const isListed = state.bots.some(
    (bot) => bot.environmentId === recipient.environmentId && bot.projectId === recipient.projectId,
  );
  if (delivery === null || !isListed) return { _tag: "ask", reason: "bot-gone" };
  const { environmentId, threadId, notice } = delivery;
  const maxFileBytes = state.maxFileBytes(environmentId);
  const selected = selectIncomingShareAttachments({
    attachments: share.attachments,
    maxFileAttachmentBytes:
      maxFileBytes === undefined ? PROVIDER_SEND_TURN_MAX_FILE_BYTES : maxFileBytes,
  });
  const warnings = [...share.warnings, ...selected.warnings];
  // Every warning is a file left out; the note alone would ask about something that never came.
  if (selected.attachments.length === 0 && (warnings.length > 0 || share.text.length === 0)) {
    return { _tag: "ask", reason: "nothing-to-send" };
  }
  return {
    _tag: "send",
    notice,
    warnings,
    // Model and modes stay unset so the thread's own settings apply; the ids come from the
    // share, so a crash before it is consumed cannot send it twice.
    message: {
      environmentId,
      threadId,
      messageId: MessageId.make(share.id),
      commandId: CommandId.make(`${share.id}:send`),
      text: share.text,
      attachments: selected.attachments,
      dispatchMode: "queue",
      createdAt: share.createdAt,
    },
  };
}
