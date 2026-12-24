import type { ProgressEntry } from "@t3tools/client-runtime/state/progress";
import type { TurnWork } from "@t3tools/client-runtime/state/pill";
import { progressView } from "@t3tools/shared/progress";
import { CheckIcon, ListChecksIcon, SparkleIcon, TerminalIcon } from "lucide-react";

import { useNowMinute } from "../../../hooks/useNowMinute";
import { usePrimarySettings } from "../../../hooks/useSettings";
import { formatShortTimestamp } from "../../../timestampFormat";
import { ProgressMark } from "../../homeFeed/HomeProgressRow";
import { PillRow } from "./PillShell";

const MAX_PROGRESS_ROWS = 4;

/** The bot's longer work, each with how far it is and when it should be done. */
export function PillProgressRows(props: { readonly entries: ReadonlyArray<ProgressEntry> }) {
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { entries } = props;
  const shown = entries.length > MAX_PROGRESS_ROWS ? MAX_PROGRESS_ROWS - 1 : entries.length;
  return (
    <>
      {entries.slice(0, shown).map(({ environmentId, item }) => {
        const view = progressView(item, nowMs, (epochMs) =>
          formatShortTimestamp(new Date(epochMs).toISOString(), timestampFormat),
        );
        return (
          <PillRow
            key={`${environmentId}:${item.id}`}
            icon={<ProgressMark item={item} part={view.part} moving={view.moving} small />}
            label={item.title}
            detail={[view.flag?.label, ...view.facts].filter(Boolean).join(" · ")}
          />
        );
      })}
      {entries.length > shown ? (
        <p className="px-2 pt-0.5 pb-1.5 ps-8.5 text-muted-foreground">
          and {entries.length - shown} more in progress
        </p>
      ) : null}
    </>
  );
}

/** What a turn is doing, in full: its task list, the step it is on and the command it runs. */
export function WorkCard(props: {
  readonly work: TurnWork;
  readonly progress: ReadonlyArray<ProgressEntry>;
}) {
  const { action, tasks } = props.work;
  return (
    <>
      {tasks === null ? null : (
        <PillRow
          icon={<ListChecksIcon />}
          label={tasks.current}
          detail={`${tasks.done} of ${tasks.total} done`}
        />
      )}
      {action === null ? null : action.command === null ? (
        <PillRow icon={action.running ? <SparkleIcon /> : <CheckIcon />} label={action.label} />
      ) : (
        <div className="m-0.5 flex min-w-0 items-start gap-2.5 rounded-xl bg-foreground/5 px-2 py-2 text-muted-foreground [&>svg]:my-px [&>svg]:size-3.5 [&>svg]:shrink-0">
          {action.running ? <TerminalIcon aria-hidden /> : <CheckIcon aria-label="Finished" />}
          <code className="line-clamp-4 min-w-0 flex-1 select-text text-2xs leading-4 wrap-anywhere">
            {action.command}
          </code>
        </div>
      )}
      <PillProgressRows entries={props.progress} />
    </>
  );
}
