import { CommandId, type ThreadId } from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as Orchestrator from "./Orchestrator.ts";

// Removes what the removed group chats (`room:` threads) and invited members left behind.
export const sweep = Effect.fn("RemovedCollaborationSweep.sweep")(
  function* () {
    const sql = yield* SqlClient.SqlClient;
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const random = yield* SecureRandom.SecureRandom;
    const leftovers = yield* sql<{ readonly threadId: ThreadId }>`
      SELECT thread_id AS "threadId" FROM orchestration_v2_projection_threads
      WHERE deleted_at IS NULL AND (
        thread_id LIKE 'room:%'
        OR json_extract(payload_json, '$.lineage.rootThreadId') LIKE 'room:%'
        OR json_extract(payload_json, '$.linkOrigin.sessionId') LIKE 'member:%'
      )
    `;
    yield* Effect.forEach(
      leftovers,
      ({ threadId }) =>
        random.uuidV4().pipe(
          // A fixed id would replay an earlier start's rejection instead of retrying.
          Effect.flatMap((uuid) =>
            orchestrator.dispatch({
              type: "thread.delete",
              commandId: CommandId.make(`removed-collaboration:delete:${threadId}:${uuid}`),
              threadId,
            }),
          ),
          Effect.catchCause((cause) =>
            Effect.logWarning("Failed to delete a leftover group chat or member thread.", {
              threadId,
              cause,
            }),
          ),
        ),
      { discard: true },
    );
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("Failed to find threads left by group chats and members.", cause),
  ),
);
