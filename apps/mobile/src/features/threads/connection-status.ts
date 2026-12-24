import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";

export interface ConnectionStatus {
  readonly label: string;
  /** Why, once there is something to say. */
  readonly reason: string | null;
  readonly onRetry: () => void;
}

export function connectionStatus(input: {
  readonly connectionError: string | null;
  readonly connectionState: EnvironmentConnectionPhase;
  readonly environmentLabel: string | null;
  readonly onReconnect: () => void;
}): ConnectionStatus | null {
  const environmentLabel = input.environmentLabel ?? "Your machine";
  const status = (label: string): ConnectionStatus => ({
    label,
    reason: input.connectionError,
    onRetry: input.onReconnect,
  });

  switch (input.connectionState) {
    case "connecting":
    case "reconnecting":
      // Quiet retries are routine; the pill speaks up only once an attempt has failed.
      return input.connectionError === null ? null : status(`${environmentLabel} is reconnecting`);
    case "offline":
      return status("You are offline");
    case "unsupported":
      return status("This app is too old for this machine");
    case "error":
      return status(`Can't reach ${environmentLabel}`);
    case "available":
      return status(`${environmentLabel} is not connected`);
    case "connected":
      return null;
  }
}
