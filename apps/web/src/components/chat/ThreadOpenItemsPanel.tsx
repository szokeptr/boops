import { botOpenItems } from "@t3tools/client-runtime/bot-details";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { type HomeFeedEntry, useHomeFeed, useHomeFeedCommands } from "../../state/homeFeed";
import { formatShortTimestamp } from "../../timestampFormat";
import { useOpenBot } from "../bots/useBotRoster";
import { AskChoices, BotTint } from "../homeFeed/HomeAskCard";
import type { HomeCardActions } from "../homeFeed/homeFeedActions";
import { HomeTaskRow } from "../homeFeed/HomeTaskRow";
import { homeFeedCardAnchor } from "../homeFeed/useChecklistTicks";
import { useNavLayout } from "../nav/navLayout";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const isAsk = ({ card }: HomeFeedEntry) =>
  card.content.type === "question" || card.content.type === "suggestion";

/** What this bot still waits on the user for, answerable in place: Home's own card and rows. */
export function ThreadOpenItemsPanel(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const feed = useHomeFeed();
  const items = botOpenItems(feed.entries, {
    environmentId: project.environmentId,
    projectId: project.id,
  });
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const commands = useHomeFeedCommands();
  const openBot = useOpenBot();
  const actions: HomeCardActions = { update: commands.update, hide: commands.hide, openBot };
  const asks = items.filter((item) => isAsk(item.entry) && item.entry.card.response === null);
  const tasks = items.filter((item) => !isAsk(item.entry));

  // The navigation options mark a waiting bot in amber, and tasks alone never do.
  const classic = useNavLayout() === "classic";
  if (asks.length + tasks.length === 0) return null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-open-items-heading"
      title={!classic && asks.length === 0 ? "To do" : "Waiting for you"}
      data-thread-open-items-panel
    >
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {asks.map(({ entry }) => (
          <PanelAsk key={entry.card.id} entry={entry} project={project} update={commands.update} />
        ))}
        {tasks.map((task) => (
          <HomeTaskRow
            key={task.entry.card.id}
            panelOf={{ avatar: project.avatar ?? null, name: project.title }}
            task={task}
            bot={null}
            actions={actions}
            nowMs={nowMs}
            formatClock={(epochMs) =>
              formatShortTimestamp(new Date(epochMs).toISOString(), timestampFormat)
            }
          />
        ))}
      </ul>
    </ThreadDetailsSection>
  );
}

function PanelAsk(props: {
  readonly entry: HomeFeedEntry;
  readonly project: EnvironmentProject;
  readonly update: HomeCardActions["update"];
}) {
  const { entry, project } = props;
  const { content } = entry.card;
  const navigate = useNavigate();
  const [answering, setAnswering] = useState<{ readonly text: string } | null>(null);
  return (
    <li className="relative isolate mx-2.5 overflow-hidden rounded-2xl bg-card p-3 text-card-foreground">
      <BotTint bot={{ avatar: project.avatar ?? null, name: project.title }} />
      <div className="relative flex flex-col gap-2.5">
        <button
          type="button"
          aria-label={`Show on Home: ${content.title}`}
          className="cursor-pointer rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => void navigate({ to: "/", hash: homeFeedCardAnchor(entry) })}
        >
          <span className="line-clamp-3 text-pretty font-semibold text-sm leading-snug">
            {content.title}
          </span>
        </button>
        {entry.canAct ? (
          <AskChoices
            content={content}
            shortcuts={false}
            answering={answering}
            onAnswer={(response, text) => {
              setAnswering({ text });
              void props
                .update(entry, { type: "respond", response })
                .finally(() => setAnswering(null));
            }}
          />
        ) : null}
      </div>
    </li>
  );
}
