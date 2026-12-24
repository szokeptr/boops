/** Who holds which name in the tunnel zone. The provider owns the DNS and routes behind them. */
import type { ConnectAddressRefusal } from "@t3tools/contracts";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import { relayCustomAddresses } from "../persistence/schema.ts";

export interface CustomAddress {
  readonly label: string;
  readonly dnsRecordId: string | null;
}

interface Machine {
  readonly userId: string;
  readonly environmentId: string;
}

export class CustomAddressPersistenceError extends Schema.TaggedError<CustomAddressPersistenceError>()(
  "CustomAddressPersistenceError",
  {
    operation: Schema.Literals(["list", "dns-record-of", "use", "set-dns-record", "forget"]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Custom address '${this.operation}' failed`;
  }
}

export class CustomAddresses extends Context.Service<
  CustomAddresses,
  {
    /** The name in use first, then earlier ones, newest first. */
    readonly list: (
      machine: Machine,
    ) => Effect.Effect<ReadonlyArray<CustomAddress>, CustomAddressPersistenceError>;
    readonly dnsRecordOf: (
      label: string,
    ) => Effect.Effect<string | null, CustomAddressPersistenceError>;
    /** Makes `label` the machine's name and keeps its current one as an earlier name. */
    readonly use: (
      input: Machine & { readonly label: string },
    ) => Effect.Effect<
      Extract<ConnectAddressRefusal, "taken" | "other_machine"> | null,
      CustomAddressPersistenceError
    >;
    readonly setDnsRecord: (
      label: string,
      dnsRecordId: string | null,
    ) => Effect.Effect<void, CustomAddressPersistenceError>;
    readonly forget: (
      labels: ReadonlyArray<string>,
    ) => Effect.Effect<void, CustomAddressPersistenceError>;
  }
>()("t3code-relay/environments/CustomAddresses") {}

const table = relayCustomAddresses;
/** Open and reserved together: three machines with three open names each, and a few spare. */
const NAMES_PER_ACCOUNT = 12;

const make = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const failed = (operation: CustomAddressPersistenceError["operation"]) =>
    Effect.mapError((cause: unknown) => new CustomAddressPersistenceError({ operation, cause }));
  const ownedBy = (machine: Machine) =>
    and(eq(table.userId, machine.userId), eq(table.environmentId, machine.environmentId));

  const forget: CustomAddresses["Service"]["forget"] = Effect.fn("relay.custom_addresses.forget")(
    function* (labels) {
      if (labels.length === 0) return;
      yield* db
        .delete(table)
        .where(inArray(table.label, [...labels]))
        .pipe(failed("forget"));
    },
  );

  return CustomAddresses.of({
    list: Effect.fn("relay.custom_addresses.list")(function* (machine) {
      return yield* db
        .select({ label: table.label, dnsRecordId: table.dnsRecordId })
        .from(table)
        .where(ownedBy(machine))
        .orderBy(sql`${table.replacedAt} is not null`, desc(table.replacedAt))
        .pipe(failed("list"));
    }),
    dnsRecordOf: Effect.fn("relay.custom_addresses.dns_record_of")(function* (label) {
      const rows = yield* db
        .select({ dnsRecordId: table.dnsRecordId })
        .from(table)
        .where(eq(table.label, label))
        .pipe(failed("dns-record-of"));
      return rows[0]?.dnsRecordId ?? null;
    }),
    use: Effect.fn("relay.custom_addresses.use")(function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const claimed = yield* db
        .insert(table)
        .values({
          label: input.label,
          userId: input.userId,
          environmentId: input.environmentId,
          createdAt: now,
          updatedAt: now,
        })
        // Without a DNS record the account's other machine is unlinked, so its name can move here.
        .onConflictDoUpdate({
          target: table.label,
          set: { environmentId: input.environmentId, replacedAt: null, updatedAt: now },
          setWhere: sql`${table.userId} = ${input.userId} and (${table.environmentId} = ${input.environmentId} or ${table.dnsRecordId} is null)`,
        })
        .returning({ label: table.label })
        .pipe(failed("use"));
      if (claimed.length === 0) {
        const own = yield* db
          .select({ label: table.label })
          .from(table)
          .where(and(eq(table.label, input.label), eq(table.userId, input.userId)))
          .pipe(failed("use"));
        return own.length > 0 ? ("other_machine" as const) : ("taken" as const);
      }
      yield* db
        .update(table)
        .set({ replacedAt: now, updatedAt: now })
        .where(and(ownedBy(input), ne(table.label, input.label), isNull(table.replacedAt)))
        .pipe(failed("use"));
      // Oldest first, and only names nothing opens, so an account cannot collect names.
      const held = yield* db
        .select({ label: table.label, dnsRecordId: table.dnsRecordId })
        .from(table)
        .where(and(eq(table.userId, input.userId), ne(table.label, input.label)))
        .orderBy(asc(table.updatedAt))
        .pipe(failed("use"));
      const surplus = held.length + 1 - NAMES_PER_ACCOUNT;
      if (surplus > 0) {
        yield* forget(
          held
            .filter((name) => name.dnsRecordId === null)
            .slice(0, surplus)
            .map((name) => name.label),
        );
      }
      return null;
    }),
    setDnsRecord: Effect.fn("relay.custom_addresses.set_dns_record")(
      function* (label, dnsRecordId) {
        const updatedAt = DateTime.formatIso(yield* DateTime.now);
        yield* db
          .update(table)
          .set({ dnsRecordId, updatedAt })
          .where(eq(table.label, label))
          .pipe(failed("set-dns-record"));
      },
    ),
    forget,
  });
});

export const layer = Layer.effect(CustomAddresses, make);
