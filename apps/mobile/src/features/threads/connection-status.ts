import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";

export interface ConnectionStatus {
  readonly tone: "reconnecting" | "unavailable";
  readonly label: string;
  readonly onPress: () => void;
}

export function connectionStatus(input: {
  readonly connectionError: string | null;
  readonly connectionState: EnvironmentConnectionPhase;
  readonly environmentLabel: string | null;
  readonly onReconnect: () => void;
}): ConnectionStatus | null {
  const environmentLabel = input.environmentLabel ?? "Environment";
  const unavailable = (label: string): ConnectionStatus => ({
    tone: "unavailable",
    label,
    onPress: input.onReconnect,
  });

  switch (input.connectionState) {
    case "connecting":
    case "reconnecting":
      // Quiet retries are routine; surface the pill only once an attempt has failed.
      if (input.connectionError === null) return null;
      return {
        tone: "reconnecting",
        label: `Failed to connect. Retrying ${environmentLabel}...`,
        onPress: input.onReconnect,
      };
    case "offline":
      return unavailable("You are offline");
    case "unsupported":
      return unavailable("Client not supported");
    case "error":
      return unavailable(
        input.connectionError
          ? `Failed to connect to ${environmentLabel}: ${input.connectionError}`
          : `Failed to connect to ${environmentLabel}`,
      );
    case "available":
      return unavailable(`${environmentLabel} is not connected`);
    case "connected":
      return null;
  }
}
