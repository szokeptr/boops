import { useNavigation } from "@react-navigation/native";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  botProgress,
  progressBesideThread,
  progressConversationId,
} from "@t3tools/client-runtime/state/progress";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { progressView } from "@t3tools/shared/progress";
import { Keyboard } from "react-native";

import { useNowMinuteMs } from "../../lib/clock";
import { useProject } from "../../state/entities";
import { useProgress } from "../../state/progress";
import type { FloatingWorkingStatus } from "./floating-working-status";

/** The bot's work its conversation does not show otherwise; a tap opens the list of it. */
export function useProgressStatus(thread: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly id: ThreadId;
}): FloatingWorkingStatus | null {
  const { environmentId, projectId } = thread;
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const entries = useProgress();
  const now = useNowMinuteMs();
  const navigation = useNavigation();
  if (project?.mainThreadId == null) return null;
  const beside = progressBesideThread(
    botProgress(entries, { environmentId, projectId }).filter(
      ({ item }) => progressConversationId(item, project) === thread.id,
    ),
    thread.id,
    { helpers: false },
  );
  const [first] = beside;
  if (first === undefined) return null;
  const { flag, facts, part, moving } = progressView(first.item, now);
  const label =
    beside.length > 1
      ? `${beside.length} in progress`
      : `${first.item.title} · ${flag?.label ?? facts[0] ?? "In progress"}`;
  return {
    kind: "progress",
    label,
    accessibilityLabel: `${label}. Shows what is in progress`,
    item: first.item,
    part,
    moving,
    onPress: () => {
      Keyboard.dismiss();
      navigation.navigate("BotProfile", {
        environmentId: String(environmentId),
        projectId: String(projectId),
        threadId: String(thread.id),
      });
    },
  };
}
