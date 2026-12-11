import { StoredOrchestrationShellSnapshot } from "@t3tools/client-runtime/platform";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeStoredShell = Schema.decodeUnknownEffect(StoredOrchestrationShellSnapshot);

export const decodeStoredShellSnapshot = Effect.fnUntraced(function* (raw: string) {
  return yield* decodeStoredShell(yield* decodeJson(raw));
});
