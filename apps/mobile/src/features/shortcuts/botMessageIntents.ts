import { botBubbleColors } from "@t3tools/client-runtime/bot-avatar";
import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { specFor } from "@t3tools/shared/botAvatar";
import * as Schema from "effect/Schema";

import { botAvatarFileName } from "../bots/botAvatarImage";

/**
 * One bot Siri, Shortcuts and the share sheet offer. Keep in step with `BotMessageIntentStore.Bot`
 * and `ShareBot` in Swift.
 */
export interface IntentBot {
  readonly id: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly name: string;
  readonly environmentLabel: string;
  readonly avatarFileName: string;
  /** The Send button's colours in the share sheet, as in the bot's chat. */
  readonly color: string;
  readonly ink: string;
}

/**
 * Bots with a conversation to message, most recently active first. A bot with no thread yet has
 * nowhere for the message to land, so it waits until it has one.
 */
export function buildIntentBots(
  bots: ReadonlyArray<BotRow>,
  environmentLabels: ReadonlyMap<EnvironmentId, string>,
): ReadonlyArray<IntentBot> {
  return bots.flatMap((bot) => {
    if (bot.mainThreadId === null) return [];
    const colors = botBubbleColors(bot.avatar ?? specFor(bot.name));
    return [
      {
        id: bot.key,
        environmentId: bot.environmentId,
        projectId: bot.projectId,
        threadId: bot.mainThreadId,
        name: bot.name,
        environmentLabel: environmentLabels.get(bot.environmentId) ?? "",
        avatarFileName: botAvatarFileName(bot.environmentId, bot.projectId),
        color: colors.background,
        ink: colors.foreground,
      },
    ];
  });
}

export function encodeIntentBots(bots: ReadonlyArray<IntentBot>): string {
  return JSON.stringify({ version: 1, bots });
}

const IntentMessage = Schema.Struct({
  id: Schema.String,
  botId: Schema.String,
  environmentId: Schema.NonEmptyString,
  projectId: Schema.NonEmptyString,
  threadId: Schema.NonEmptyString,
  botName: Schema.String,
  text: Schema.String,
});
export type IntentMessage = typeof IntentMessage.Type;

export const decodeIntentMessage = Schema.decodeUnknownOption(Schema.fromJsonString(IntentMessage));

export type IntentMessagePlan =
  | {
      readonly _tag: "send";
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
      readonly text: string;
      /** Shown when the message has to wait for the environment to reconnect. */
      readonly notice: string | null;
    }
  | { readonly _tag: "fail"; readonly title: string; readonly message: string };

export interface BotDeliveryState {
  readonly bots: ReadonlyArray<Pick<BotRow, "environmentId" | "projectId" | "mainThreadId">>;
  /** Connection phase by environment; absent when the environment is no longer paired. */
  readonly environments: ReadonlyMap<
    EnvironmentId,
    { readonly label: string; readonly connected: boolean }
  >;
}

/**
 * Where a message handed over by iOS goes; null once its machine is unpaired. The bot's main
 * thread can change after the list was written, so the live one wins; the written one covers a
 * bot the cache no longer has.
 */
export function resolveBotDelivery(
  target: Pick<IntentMessage, "environmentId" | "projectId" | "threadId">,
  name: string,
  state: BotDeliveryState,
): {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** Shown when the message has to wait for the environment to reconnect. */
  readonly notice: string | null;
} | null {
  const environmentId = EnvironmentId.make(target.environmentId);
  const environment = state.environments.get(environmentId);
  if (environment === undefined) return null;
  const live = state.bots.find(
    (bot) => bot.environmentId === environmentId && bot.projectId === target.projectId,
  );
  return {
    environmentId,
    threadId: live?.mainThreadId ?? ThreadId.make(target.threadId),
    notice: environment.connected
      ? null
      : `${environment.label || "This machine"} is offline. Your message to ${name} sends when Boops reconnects.`,
  };
}

export function planIntentMessage(
  message: IntentMessage,
  state: BotDeliveryState,
): IntentMessagePlan {
  const text = message.text.trim();
  const name = message.botName || "the bot";
  if (text.length === 0) {
    return { _tag: "fail", title: "Nothing to send", message: `The message to ${name} was empty.` };
  }
  const delivery = resolveBotDelivery(message, name, state);
  if (delivery === null) {
    return {
      _tag: "fail",
      title: "Message not sent",
      message: `Boops is no longer paired with the machine ${name} runs on. Your message: “${text}”`,
    };
  }
  return { _tag: "send", ...delivery, text };
}
