import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { threadKey } from "./entities.ts";

export type ThreadHistoryLoadEarlierResult =
  | { readonly _tag: "loaded" }
  | { readonly _tag: "noop" }
  | { readonly _tag: "busy" }
  | { readonly _tag: "error"; readonly message: string };

export type ThreadHistoryHandler = {
  readonly loadEarlier: (
    throughEntryId?: string,
    workAnchorId?: string,
  ) => Effect.Effect<ThreadHistoryLoadEarlierResult>;
  readonly reconcilePendingWork: () => Effect.Effect<void>;
};

export type ThreadHistoryRegistration = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly handler: ThreadHistoryHandler;
};

export class ThreadHistoryController extends Context.Service<
  ThreadHistoryController,
  {
    readonly register: (
      environmentId: EnvironmentId,
      threadId: ThreadId,
      handler: ThreadHistoryHandler,
    ) => Effect.Effect<ThreadHistoryRegistration>;
    readonly unregister: (registration: ThreadHistoryRegistration) => Effect.Effect<void>;
    readonly loadEarlier: (
      environmentId: EnvironmentId,
      threadId: ThreadId,
      throughEntryId?: string,
      workAnchorId?: string,
    ) => Effect.Effect<ThreadHistoryLoadEarlierResult>;
    readonly reconcilePendingWork: (
      environmentId: EnvironmentId,
      threadId: ThreadId,
    ) => Effect.Effect<void>;
  }
>()("@t3tools/client-runtime/state/threadHistoryController") {}

const OPENING_WAIT = "10 seconds";

export const layer: Layer.Layer<ThreadHistoryController> = Layer.effect(
  ThreadHistoryController,
  Effect.gen(function* () {
    const handlers = yield* SubscriptionRef.make(new Map<string, ThreadHistoryHandler>());
    return ThreadHistoryController.of({
      register: Effect.fn("ThreadHistoryController.register")(
        function (environmentId, threadId, handler) {
          return SubscriptionRef.update(handlers, (current) => {
            const next = new Map(current);
            next.set(threadKey({ environmentId, threadId }), handler);
            return next;
          }).pipe(
            Effect.as({
              environmentId,
              threadId,
              handler,
            } satisfies ThreadHistoryRegistration),
          );
        },
      ),
      unregister: Effect.fn("ThreadHistoryController.unregister")(function (registration) {
        return SubscriptionRef.update(handlers, (current) => {
          const key = threadKey({
            environmentId: registration.environmentId,
            threadId: registration.threadId,
          });
          // Only remove when this registration still owns the slot. An older
          // fiber finalizer must not delete a newer handler for the same key.
          if (current.get(key) !== registration.handler) {
            return current;
          }
          const next = new Map(current);
          next.delete(key);
          return next;
        });
      }),
      loadEarlier: Effect.fn("ThreadHistoryController.loadEarlier")(
        function (environmentId, threadId, throughEntryId, workAnchorId) {
          return SubscriptionRef.changes(handlers).pipe(
            Stream.map((current) => current.get(threadKey({ environmentId, threadId }))),
            Stream.filter((handler) => handler !== undefined),
            Stream.runHead,
            // A thread seen before shows from memory a moment before its handler registers.
            Effect.timeoutOption(OPENING_WAIT),
            Effect.map(Option.flatten),
            Effect.flatMap(
              Option.match({
                onNone: () =>
                  Effect.succeed({ _tag: "noop" } satisfies ThreadHistoryLoadEarlierResult),
                onSome: (handler) => handler.loadEarlier(throughEntryId, workAnchorId),
              }),
            ),
          );
        },
      ),
      reconcilePendingWork: Effect.fn("ThreadHistoryController.reconcilePendingWork")(
        function (environmentId, threadId) {
          return SubscriptionRef.get(handlers).pipe(
            Effect.flatMap(
              (current) =>
                current.get(threadKey({ environmentId, threadId }))?.reconcilePendingWork() ??
                Effect.void,
            ),
          );
        },
      ),
    });
  }),
);
