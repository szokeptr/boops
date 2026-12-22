import { type BotRow, deriveBotList } from "@t3tools/client-runtime/state/bot-list";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useQuietThreadShells } from "../../state/entities";

const NO_MACHINE_LABELS = new Map<EnvironmentId, string>();

/** The sidebar's own derivation, so a bot's status and last activity read the same everywhere. */
export function useBotRow(project: EnvironmentProject | null): BotRow | null {
  const threads = useQuietThreadShells();
  const nowMinute = useNowMinute();
  if (project === null) return null;
  return (
    deriveBotList({
      now: Date.parse(`${nowMinute}:00.000Z`),
      projects: [project],
      threads,
      machineLabels: NO_MACHINE_LABELS,
    })[0] ?? null
  );
}
