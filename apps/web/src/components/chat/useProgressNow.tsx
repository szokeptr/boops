import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  botProgress,
  progressBesideThread,
  progressConversationId,
} from "@t3tools/client-runtime/state/progress";
import type { ThreadId } from "@t3tools/contracts";
import { progressView } from "@t3tools/shared/progress";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useProgress } from "../../state/progress";
import { formatShortTimestamp } from "../../timestampFormat";
import { ProgressMark } from "../homeFeed/HomeProgressRow";
import type { ThreadNowItem } from "./ThreadNow";

/** The bot's work this conversation has no line for yet: renders, deliveries, threads elsewhere. */
export function useProgressNow(
  project: EnvironmentProject | null | undefined,
  threadId: ThreadId,
): ThreadNowItem | null {
  const entries = useProgress();
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  if (project?.mainThreadId == null) return null;
  const beside = progressBesideThread(
    botProgress(entries, { environmentId: project.environmentId, projectId: project.id }).filter(
      ({ item }) => progressConversationId(item, project) === threadId,
    ),
    threadId,
    { helpers: true },
  );
  const [first] = beside;
  if (first === undefined) return null;
  const { item } = first;
  const view = progressView(item, nowMs, (epochMs) =>
    formatShortTimestamp(new Date(epochMs).toISOString(), timestampFormat),
  );
  const status = [view.flag?.label, ...view.facts].filter(Boolean).join(" · ");
  return {
    id: `progress:${item.id}`,
    icon: <ProgressMark item={item} part={view.part} moving={view.moving} small />,
    title: item.title,
    description:
      beside.length === 1 ? status : `${status}, and ${beside.length - 1} more in progress`,
  };
}
