import { assert, it } from "@effect/vitest";
import {
  CommandId,
  type OrchestrationV2LinkOrigin,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { CodexProviderCapabilitiesV2 } from "./Adapters/CodexAdapterV2.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as RemovedCollaborationSweep from "./RemovedCollaborationSweep.ts";
import * as ProviderReplayHarness from "./testkit/ProviderReplayHarness.ts";

const instanceId = ProviderInstanceId.make("codex");
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilitiesV2),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed to delete threads"),
} as ProviderAdapter.ProviderAdapterV2["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
const layerTest = Layer.mergeAll(
  layerDatabase,
  SecureRandom.layerWebCrypto,
  ProjectionStore.layer.pipe(Layer.provide(layerDatabase)),
  ProviderReplayHarness.layerWithRegistry(
    { name: "removed-collaboration" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  ),
);

it.effect("deletes the threads group chats and invited members left behind, once", () =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const create = (id: string, linkOrigin?: OrchestrationV2LinkOrigin) =>
      orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make(`create:${id}`),
        threadId: ThreadId.make(id),
        projectId: ProjectId.make("project:bot"),
        title: id,
        modelSelection: { instanceId, model: "gpt-5.1-codex" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdBy: "user",
        creationSource: "web",
        ...(linkOrigin === undefined ? {} : { linkOrigin }),
      });
    // A delete rejected on an earlier start must not be replayed on the next one.
    yield* orchestrator
      .dispatch({
        type: "thread.delete",
        commandId: CommandId.make("removed-collaboration:delete:room:room-1:project:bot"),
        threadId: ThreadId.make("room:room-1:project:bot"),
      })
      .pipe(Effect.ignore);
    yield* create("room:room-1:project:bot");
    yield* create("thread:member", { sessionId: "member:anna", label: "Anna" });
    yield* create("thread:owner");
    yield* create("thread:linked", { sessionId: "mcp-session:laptop", label: "Laptop" });

    yield* RemovedCollaborationSweep.sweep();
    yield* RemovedCollaborationSweep.sweep();

    const deleted = yield* Effect.forEach(
      ["room:room-1:project:bot", "thread:member", "thread:owner", "thread:linked"],
      (id) =>
        projections
          .getThread(ThreadId.make(id))
          .pipe(Effect.map((thread) => [id, thread.deletedAt !== null] as const)),
    );
    assert.deepStrictEqual(deleted, [
      ["room:room-1:project:bot", true],
      ["thread:member", true],
      ["thread:owner", false],
      ["thread:linked", false],
    ]);
  }).pipe(Effect.provide(layerTest)),
);
