import { assert, it } from "@effect/vitest";
import { SidebarSectionId, type SidebarLayout } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SidebarLayouts from "./SidebarLayouts.ts";

const layer = SidebarLayouts.layer.pipe(Layer.provide(SqlitePersistence.layerMemory));

const layoutWith = (title: string): SidebarLayout => ({
  sections: [
    { id: SidebarSectionId.make("s1"), title, collapsed: false, items: ["bot:env:project-1"] },
  ],
});

it.effect("pushes a layout change to every subscribed client", () =>
  Effect.gen(function* () {
    const layouts = yield* SidebarLayouts.SidebarLayouts;
    const updates = yield* Queue.unbounded<SidebarLayout>();
    const fiber = yield* layouts.subscribe.pipe(
      Stream.runForEach((layout) => Queue.offer(updates, layout)),
      Effect.forkScoped,
    );
    assert.deepEqual(yield* Queue.take(updates), { sections: [] });

    yield* layouts.set(layoutWith("Work"));
    assert.deepEqual(yield* Queue.take(updates), layoutWith("Work"));
    assert.deepEqual(yield* layouts.subscribe.pipe(Stream.take(1), Stream.runCollect), [
      layoutWith("Work"),
    ]);
    yield* Fiber.interrupt(fiber);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
