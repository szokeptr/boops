/** The owner's sidebar sections, kept on the server so every client shows the same layout. */
import { EMPTY_SIDEBAR_LAYOUT, SidebarLayout, SidebarLayoutError } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

// The one row's key; `viewer_key` once also held invited members' layouts.
const OWNER_VIEWER_KEY = "owner";

const decodeLayout = Schema.decodeUnknownEffect(Schema.fromJsonString(SidebarLayout));
const encodeLayout = Schema.encodeEffect(Schema.fromJsonString(SidebarLayout));

const persistence = (cause: unknown) => new SidebarLayoutError({ cause });

export class SidebarLayouts extends Context.Service<
  SidebarLayouts,
  {
    /** The layout now, then again after any client changes it. */
    readonly subscribe: Stream.Stream<SidebarLayout, SidebarLayoutError>;
    readonly set: (layout: SidebarLayout) => Effect.Effect<void, SidebarLayoutError>;
  }
>()("boops/sidebarLayout/SidebarLayouts") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const changes = yield* PubSub.unbounded<void>();

  const read = Effect.fn("SidebarLayouts.read")(function* () {
    const rows = yield* sql<{ readonly layoutJson: string }>`
      SELECT layout_json AS "layoutJson" FROM sidebar_layouts WHERE viewer_key = ${OWNER_VIEWER_KEY}
    `.pipe(NodeSqliteClient.readOnly, Effect.mapError(persistence));
    const row = rows[0];
    if (row === undefined) return EMPTY_SIDEBAR_LAYOUT;
    // A layout this build cannot read starts over rather than locking the owner out.
    return yield* decodeLayout(row.layoutJson).pipe(
      Effect.catch((cause) =>
        Effect.logWarning("Unreadable sidebar layout", { cause }).pipe(
          Effect.as(EMPTY_SIDEBAR_LAYOUT),
        ),
      ),
    );
  });

  const subscribe: SidebarLayouts["Service"]["subscribe"] = Stream.unwrap(
    Effect.gen(function* () {
      // Subscribe before the first read so no change between them is missed.
      const signals = yield* PubSub.subscribe(changes);
      return Stream.concat(
        Stream.fromEffect(read()),
        Stream.fromSubscription(signals).pipe(Stream.mapEffect(() => read())),
      );
    }),
  );

  const set: SidebarLayouts["Service"]["set"] = Effect.fn("SidebarLayouts.set")(function* (layout) {
    const layoutJson = yield* encodeLayout(layout).pipe(Effect.mapError(persistence));
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
        INSERT INTO sidebar_layouts (viewer_key, layout_json, updated_at)
        VALUES (${OWNER_VIEWER_KEY}, ${layoutJson}, ${updatedAt})
        ON CONFLICT (viewer_key) DO UPDATE SET
          layout_json = excluded.layout_json,
          updated_at = excluded.updated_at
      `.pipe(Effect.mapError(persistence));
    yield* PubSub.publish(changes, undefined);
  });

  return SidebarLayouts.of({ subscribe, set });
});

export const layer = Layer.effect(SidebarLayouts, make);
