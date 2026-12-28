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
  /** The bot's machine is gone, or takes none of it: the app asks which bot instead. */
  | { readonly _tag: "ask" };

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
  if (delivery === null) return { _tag: "ask" };
  const { environmentId, threadId, notice } = delivery;
  const maxFileBytes = state.maxFileBytes(environmentId);
  const selected = selectIncomingShareAttachments({
    attachments: share.attachments,
    maxFileAttachmentBytes:
      maxFileBytes === undefined ? PROVIDER_SEND_TURN_MAX_FILE_BYTES : maxFileBytes,
  });
  const lostEverything = share.attachments.length > 0 && selected.attachments.length === 0;
  if (lostEverything || (share.text.length === 0 && selected.attachments.length === 0)) {
    return { _tag: "ask" };
  }
  return {
    _tag: "send",
    notice,
    warnings: [...share.warnings, ...selected.warnings],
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
