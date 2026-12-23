import {
  botConnections,
  botOpenItems,
  botRoutines,
  type BotOpenItem,
} from "@t3tools/client-runtime/bot-details";
import { connectionLabel, connectionStatusLabel } from "@t3tools/client-runtime/connectors";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  botProgress,
  finishedLine,
  foldProgress,
  listProgress,
  type ProgressEntry,
  progressEntryKey,
} from "@t3tools/client-runtime/state/progress";
import type { ThreadId } from "@t3tools/contracts";
import { progressView } from "@t3tools/shared/progress";
import { useState } from "react";
import { Platform, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { useNowMinuteMs } from "../../lib/clock";
import { useConnectorCatalog, useConnectorConnections } from "../../state/connectors";
import { useAllHomeFeeds, type EnvironmentHomeFeedCard } from "../../state/homeFeed";
import { useEnvironmentQuery } from "../../state/query";
import { useProgress } from "../../state/progress";
import { serverEnvironment } from "../../state/server";
import { ProgressMark } from "../home-feed/ProgressRow";
import { ListRow, ListSection, SectionTitle } from "../projects/AddProjectScreen";
import {
  describeSchedule,
  formatNextScheduledTaskRun,
} from "../settings/scheduledTaskPresentation";

const ROW_ICON_SIZE = Platform.OS === "android" ? 24 : 17;

type RowSymbol = Parameters<typeof SymbolView>[0]["name"];

function RowIcon(props: { readonly name: RowSymbol }) {
  return <SymbolView name={props.name} size={ROW_ICON_SIZE} tintColorClassName="accent-icon" />;
}

const OPEN_ITEM_ICON: Record<string, RowSymbol> = {
  checklist: "list.number",
  reminder: "bell.badge",
  event: "calendar.badge.clock",
  question: "questionmark.bubble",
  suggestion: "sparkles",
};

function openItemSubtitle(item: BotOpenItem<EnvironmentHomeFeedCard>, now: number) {
  if (item.remaining !== null) return `${item.remaining} left`;
  if (item.dueAt !== null) {
    const due = new Date(item.dueAt);
    if (due.getTime() <= now) return item.entry.card.content.type === "event" ? "Now" : "Overdue";
    return `Due ${due.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
  }
  return item.entry.card.content.type === "question" ? "Needs your answer" : "Waiting on you";
}

/** What the bot is waiting on, what it will run next, and what it can reach. */
export function BotProfileDetails(props: {
  readonly project: EnvironmentProject;
  /** The conversation the profile was opened from, for routines bound to it. */
  readonly threadId: ThreadId | null;
}) {
  const { project } = props;
  const now = useNowMinuteMs();
  const feed = useAllHomeFeeds();
  const openItems = botOpenItems(feed.cards, {
    environmentId: project.environmentId,
    projectId: project.id,
  });
  const progress = listProgress(
    botProgress(useProgress(), { environmentId: project.environmentId, projectId: project.id }),
  );
  const work = foldProgress(progress?.rows ?? []);
  const finished = progress?.finished ?? [];
  const [allFinished, setAllFinished] = useState(false);
  const progressRow = (entry: ProgressEntry, isFirst: boolean) => {
    const { item } = entry;
    const view = progressView(item, now);
    const status = [view.flag?.label, ...view.facts].filter(Boolean).join(" · ");
    return (
      <ListRow
        key={progressEntryKey(entry)}
        title={item.title}
        titleWeight="regular"
        subtitle={item.note === null ? status : `${status}\n${item.note}`}
        icon={
          <ProgressMark
            item={item}
            part={view.part}
            moving={view.moving}
            size={ROW_ICON_SIZE + 3}
          />
        }
        isFirst={isFirst}
        right={null}
      />
    );
  };
  const tasks = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: project.environmentId, input: {} }),
  );
  const routines = botRoutines(tasks.data?.tasks ?? [], {
    projectId: project.id,
    threadId: props.threadId,
  });
  const connectorsEnvironmentId =
    (project.connectionIds?.length ?? 0) > 0 ? project.environmentId : null;
  const { connections } = useConnectorConnections(connectorsEnvironmentId);
  const { entries: catalog } = useConnectorCatalog(connectorsEnvironmentId);
  const sources = botConnections(connections, project.connectionIds);

  return (
    <>
      {progress ? (
        <View className="gap-2 pt-2">
          <SectionTitle>{progress.title}</SectionTitle>
          <ListSection>
            {work.map((entry, index) => progressRow(entry, index === 0))}
            {finished.length > 1 ? (
              <ListRow
                title={finishedLine(finished).label}
                titleWeight="regular"
                subtitle={allFinished ? undefined : finishedLine(finished).names}
                icon={<RowIcon name="checkmark.circle" />}
                isFirst={work.length === 0}
                onPress={() => setAllFinished(!allFinished)}
                right={
                  <SymbolView
                    name={allFinished ? "chevron.up" : "chevron.down"}
                    size={13}
                    tintColorClassName="accent-icon-subtle"
                  />
                }
              />
            ) : null}
            {finished.length === 1 || allFinished
              ? finished.map((entry, index) =>
                  progressRow(entry, finished.length === 1 && work.length + index === 0),
                )
              : null}
          </ListSection>
        </View>
      ) : null}
      {openItems.length > 0 ? (
        <View className="gap-2 pt-2">
          <SectionTitle>Open items</SectionTitle>
          <ListSection>
            {openItems.map((item, index) => (
              <ListRow
                key={`${item.entry.environmentId}:${item.entry.card.id}`}
                title={item.entry.card.content.title}
                titleWeight="regular"
                subtitle={openItemSubtitle(item, now)}
                icon={
                  <RowIcon name={OPEN_ITEM_ICON[item.entry.card.content.type] ?? "bell.badge"} />
                }
                isFirst={index === 0}
                right={null}
              />
            ))}
          </ListSection>
        </View>
      ) : null}
      {routines.length > 0 ? (
        <View className="gap-2 pt-2">
          <SectionTitle>Routines</SectionTitle>
          <ListSection>
            {routines.map((task, index) => (
              <ListRow
                key={task.id}
                title={task.title}
                titleWeight="regular"
                subtitle={
                  !task.enabled
                    ? `${describeSchedule(task)} · Paused`
                    : task.nextRunAt === null
                      ? describeSchedule(task)
                      : `${describeSchedule(task)} · ${formatNextScheduledTaskRun(task.nextRunAt, now)}`
                }
                icon={<RowIcon name="clock" />}
                isFirst={index === 0}
                right={null}
              />
            ))}
          </ListSection>
        </View>
      ) : null}
      {sources.length > 0 ? (
        <View className="gap-2 pt-2">
          <SectionTitle>Connected sources</SectionTitle>
          <ListSection>
            {sources.map((connection, index) => (
              <ListRow
                key={connection.id}
                title={connectionLabel(connection, catalog)}
                titleWeight="regular"
                subtitle={
                  connection.status === "connected" ? null : connectionStatusLabel(connection)
                }
                icon={<RowIcon name="link" />}
                isFirst={index === 0}
                right={null}
              />
            ))}
          </ListSection>
        </View>
      ) : null}
    </>
  );
}
