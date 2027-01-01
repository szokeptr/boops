import * as Schema from "effect/Schema";

import { EnvironmentId, ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { BotMcpDelivery, BotMessageText } from "./bot.ts";

/**
 * What the account's machines say to each other about bots. Each request is one short-lived JWT the
 * sending environment signs, so the sender, the receiver and the whole request are bound together.
 */

export const PeerBotMessageId = TrimmedNonEmptyString.check(Schema.isMaxLength(100));
export type PeerBotMessageId = typeof PeerBotMessageId.Type;

const PeerBotName = TrimmedNonEmptyString.check(Schema.isMaxLength(200));

export const PeerBot = Schema.Struct({
  projectId: ProjectId,
  name: PeerBotName,
  talksWithAnyBot: Schema.Boolean,
  archived: Schema.Boolean,
});
export type PeerBot = typeof PeerBot.Type;

export const PeerBotRequest = Schema.Union([
  Schema.Struct({ type: Schema.Literal("list") }),
  Schema.Struct({
    type: Schema.Literal("message"),
    /** The same on every retry, so a message delivered twice is posted once. */
    id: PeerBotMessageId,
    from: Schema.Struct({
      projectId: ProjectId,
      name: PeerBotName,
      talksWithAnyBot: Schema.Boolean,
      /** The sending turn may act for someone other than the user, so it may only answer. */
      confined: Schema.Boolean,
    }),
    toProjectId: ProjectId,
    text: BotMessageText,
    /** The receiver's own message this one answers. A confined turn must name one. */
    answers: Schema.optional(PeerBotMessageId),
  }),
]);
export type PeerBotRequest = typeof PeerBotRequest.Type;

export const PeerBotProofPayload = Schema.Struct({
  iss: TrimmedNonEmptyString,
  aud: TrimmedNonEmptyString,
  /** The Boops Connect account both machines are linked to. */
  sub: TrimmedNonEmptyString,
  jti: TrimmedNonEmptyString,
  iat: Schema.Int,
  exp: Schema.Int,
  request: PeerBotRequest,
});
export type PeerBotProofPayload = typeof PeerBotProofPayload.Type;

export const PeerBotCall = Schema.Struct({
  // Room for the longest message, escaped and base64url encoded.
  proof: TrimmedNonEmptyString.check(Schema.isMaxLength(400_000)),
});
export type PeerBotCall = typeof PeerBotCall.Type;

export const PeerBotAnswer = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("bots"),
    label: TrimmedNonEmptyString,
    bots: Schema.Array(PeerBot),
  }),
  Schema.Struct({ type: Schema.Literal("accepted"), delivery: BotMcpDelivery.fields.delivery }),
  /** Final: sending the same message again gets the same answer. */
  Schema.Struct({ type: Schema.Literal("refused"), reason: TrimmedNonEmptyString }),
]);
export type PeerBotAnswer = typeof PeerBotAnswer.Type;

/** Who answers at a machine's address, and the key its requests are signed with. */
export const PeerBotIdentity = Schema.Struct({
  environmentId: EnvironmentId,
  publicKey: TrimmedNonEmptyString,
});
export type PeerBotIdentity = typeof PeerBotIdentity.Type;
