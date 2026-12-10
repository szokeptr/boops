import { requireOptionalNativeModule } from "expo";

interface T3WatchBridgeModule {
  isSupported(): boolean;
  updateContext(json: string): Promise<void>;
}

// iOS only; elsewhere the module is absent and the watch has nothing to sync.
const native = requireOptionalNativeModule<T3WatchBridgeModule>("T3WatchBridge");

/** A paired watch has the app installed, so the phone has someone to hand context to. */
export function isWatchSupported(): boolean {
  return native?.isSupported() ?? false;
}

/** Replaces what the watch knows; it keeps only the latest context. */
export async function updateWatchContext(json: string): Promise<void> {
  await native?.updateContext(json);
}
