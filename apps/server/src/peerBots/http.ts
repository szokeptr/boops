import {
  EnvironmentHttpApi,
  EnvironmentHttpInternalServerError,
  EnvironmentHttpUnauthorizedError,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as AccountPeers from "./AccountPeers.ts";
import * as PeerBots from "./PeerBots.ts";

const tryAgain = (error: { readonly message: string; readonly cause?: unknown }) =>
  Effect.logWarning(error.message, { cause: error.cause }).pipe(
    Effect.andThen(Effect.fail(new EnvironmentHttpInternalServerError({ message: error.message }))),
  );

/** Other machines on the account; the signed proof in each request is its only credential. */
export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "peerBots",
  Effect.fnUntraced(function* (handlers) {
    const peers = yield* AccountPeers.AccountPeers;
    const peerBots = yield* PeerBots.PeerBots;
    return handlers
      .handle("identity", () => peers.identity)
      .handle("call", ({ payload }) =>
        peerBots.answer(payload.proof).pipe(
          Effect.catchTags({
            PeerProofRejectedError: (error) =>
              Effect.fail(new EnvironmentHttpUnauthorizedError({ message: error.message })),
            PeerProofUncheckedError: tryAgain,
            PeerBotsBusyError: tryAgain,
          }),
        ),
      );
  }),
);
