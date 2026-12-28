import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { type BotAvatarManifest, botAvatarFileName } from "../bots/botAvatarImage";

/** What iOS was last told about each bot, by bot key. */
export const ShareSuggestionLog = Schema.Record(
  Schema.String,
  Schema.Struct({
    environmentId: EnvironmentId,
    name: Schema.String,
    /** The avatar file's signature, which changes with the bot's look. */
    avatar: Schema.String,
    sentAt: Schema.Finite,
  }),
);
export type ShareSuggestionLog = typeof ShareSuggestionLog.Type;

export interface ShareDonation {
  readonly id: string;
  readonly avatarFileName: string;
  /** Set when iOS still shows an older name or look, which has to go first. */
  readonly replaces: boolean;
  readonly entry: ShareSuggestionLog[string];
}

type SuggestedBot = Pick<
  BotRow,
  "key" | "environmentId" | "projectId" | "name" | "mainThreadId" | "lastActivityAt"
> & { readonly lastMessagePreview: string | null };

/**
 * Brings the share sheet's bots in line with the app's. A bot is suggested once it has a
 * conversation, and again on each message to it, which is how iOS learns whom you share with.
 * It goes once it is archived or deleted, or its machine is unpaired, as signing out does; a
 * bot missing from an offline machine proves nothing.
 */
export function planShareSuggestions(input: {
  readonly bots: ReadonlyArray<SuggestedBot>;
  readonly archivedBotKeys: ReadonlySet<string>;
  readonly log: ShareSuggestionLog;
  readonly avatars: BotAvatarManifest;
  /** When you last messaged a bot since the previous plan, by bot key. */
  readonly messagedAt: ReadonlyMap<string, number>;
  /** Null until the paired machines are read from disk. */
  readonly pairedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly isLive: (environmentId: EnvironmentId) => boolean;
}): {
  readonly donate: ReadonlyArray<ShareDonation>;
  readonly remove: ReadonlyArray<string>;
} {
  const donate: ShareDonation[] = [];
  const listed = new Set<string>();
  for (const bot of input.bots) {
    listed.add(bot.key);
    if (bot.mainThreadId === null) continue;
    const avatarFileName = botAvatarFileName(bot.environmentId, bot.projectId);
    // Without its picture a bot would show as initials, so it waits for the export.
    const avatar = input.avatars[avatarFileName]?.signature;
    if (avatar === undefined) continue;
    const known = input.log[bot.key];
    const messagedAt = input.messagedAt.get(bot.key);
    const isMessaged = messagedAt !== undefined && messagedAt > (known?.sentAt ?? 0);
    const isChanged = known !== undefined && (known.name !== bot.name || known.avatar !== avatar);
    const isNew = known === undefined && bot.lastMessagePreview !== null;
    if (!isMessaged && !isChanged && !isNew) continue;
    donate.push({
      id: bot.key,
      avatarFileName,
      replaces: isChanged,
      entry: {
        environmentId: bot.environmentId,
        name: bot.name,
        avatar,
        sentAt: isMessaged ? messagedAt : (known?.sentAt ?? Date.parse(bot.lastActivityAt)),
      },
    });
  }
  const { pairedEnvironmentIds } = input;
  const remove = Object.entries(input.log).flatMap(([key, { environmentId }]) => {
    if (listed.has(key)) return [];
    const isUnpaired = pairedEnvironmentIds !== null && !pairedEnvironmentIds.has(environmentId);
    return isUnpaired || input.archivedBotKeys.has(key) || input.isLive(environmentId) ? [key] : [];
  });
  return { donate, remove };
}
