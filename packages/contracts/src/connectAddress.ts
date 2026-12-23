import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Why a machine cannot have a name: badly formed, reserved, someone else's, or already in use. */
export const ConnectAddressRefusal = Schema.Literals([
  "format",
  "reserved",
  "taken",
  "other_machine",
]);
export type ConnectAddressRefusal = typeof ConnectAddressRefusal.Type;

/** `peter` in `peter.getboops.com`. */
export const ConnectAddressLabel = TrimmedNonEmptyString.check(Schema.isMaxLength(63));

/** The name a person chose for this machine's Boops Connect address. */
export const ConnectAddress = Schema.Union([
  /** No tunnel, or a relay that does not offer names. */
  Schema.Struct({ status: Schema.Literal("off") }),
  /** The relay could not be asked. */
  Schema.Struct({ status: Schema.Literal("unreachable") }),
  Schema.Struct({
    status: Schema.Literal("ready"),
    /** `getboops.com`. */
    domain: TrimmedNonEmptyString,
    label: Schema.NullOr(ConnectAddressLabel),
    /** Earlier names that still open this machine, newest first. */
    previousLabels: Schema.Array(ConnectAddressLabel),
  }),
]);
export type ConnectAddress = typeof ConnectAddress.Type;

export const ConnectAddressSubscribeInput = Schema.Struct({});

/** `null` goes back to the generated address and gives up every name. */
export const ConnectAddressSetInput = Schema.Struct({
  label: Schema.NullOr(ConnectAddressLabel),
});
export type ConnectAddressSetInput = typeof ConnectAddressSetInput.Type;

export class ConnectAddressError extends Schema.TaggedError<ConnectAddressError>()(
  "ConnectAddressError",
  {
    reason: Schema.Union([ConnectAddressRefusal, Schema.Literal("unavailable")]),
    message: Schema.String,
  },
) {}
