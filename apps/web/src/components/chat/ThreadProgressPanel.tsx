import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  botProgress,
  foldProgress,
  listProgress,
  type ProgressEntry,
  progressEntryKey,
} from "@t3tools/client-runtime/state/progress";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useProgress } from "../../state/progress";
import { formatShortTimestamp } from "../../timestampFormat";
import { HomeFinishedRows, HomeProgressRow } from "../homeFeed/HomeProgressRow";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

/** What this bot has in flight: Home's own rows. */
export function ThreadProgressPanel(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const list = listProgress(
    botProgress(useProgress(), { environmentId: project.environmentId, projectId: project.id }),
  );
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  if (list === null) return null;
  const renderRow = (entry: ProgressEntry) => (
    <HomeProgressRow
      key={progressEntryKey(entry)}
      panelOf={{
        avatar: project.avatar ?? null,
        name: project.title,
        mainThreadId: project.mainThreadId ?? null,
      }}
      entry={entry}
      bot={null}
      nowMs={nowMs}
      formatClock={(epochMs) =>
        formatShortTimestamp(new Date(epochMs).toISOString(), timestampFormat)
      }
    />
  );
  return (
    <ThreadDetailsSection headingId="thread-details-progress-heading" title={list.title}>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {foldProgress(list.rows).map(renderRow)}
        <HomeFinishedRows inPanel entries={list.finished} renderRow={renderRow} />
      </ul>
    </ThreadDetailsSection>
  );
}
