import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import {
  homeHeadline,
  nextCheckInLabel,
  workingLabel,
} from "@t3tools/client-runtime/state/homePresentation";
import {
  foldProgress,
  listProgress,
  progressConversationId,
  type ProgressEntry,
  progressEntryKey,
  progressSummary,
} from "@t3tools/client-runtime/state/progress";
import type { EnvironmentId } from "@t3tools/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { ChevronDownIcon, ClockIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useBotRows } from "~/hooks/useBotRows";
import { useNowMinute } from "~/hooks/useNowMinute";
import { usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useAllEnvironmentArtifacts } from "~/state/artifacts";
import {
  type HomeFeedEntry,
  useHomeFeed,
  useHomeFeedCommands,
  useHomeFeedRefreshTimes,
} from "~/state/homeFeed";
import { useAnswerProgress, useProgress } from "~/state/progress";
import { formatShortTimestamp } from "~/timestampFormat";

import { ArtifactTile } from "../artifacts/ArtifactTile";
import { compareArtifacts } from "../artifacts/artifactThumbnails";
import { useOpenBot } from "../bots/useBotRoster";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { toastManager } from "../ui/toast";
import { askTitle, HomeAskCard } from "./HomeAskCard";
import type { HomeCardActions } from "./homeFeedActions";
import { CHECK_IN_SCHEDULES, checkInScheduleOf } from "./homeFeed.logic";
import { CrewLine, WaitingLine } from "./HomeLine";
import { HomeNoteRow, HomeTile } from "./HomeNews";
import { HomeFinishedRows, HomeProgressRow } from "./HomeProgressRow";
import { HomeTaskRow } from "./HomeTaskRow";
import { homeFeedCardAnchor } from "./useChecklistTicks";
import { type Ask, type LineBot, useHomeBriefing } from "./useHomeBriefing";

const FOLDED_TASKS = 4;
const SHELF_ARTIFACTS = 4;
const IN_PROGRESS_ID = "in-progress";

const entryKey = (entry: HomeFeedEntry) => `${entry.environmentId}:${entry.card.id}`;

/** Home: what every bot needs from the user, then what to do, then what to read. */
export function HomeFeed() {
  const feed = useHomeFeed();
  const commands = useHomeFeedCommands();
  const openBot = useOpenBot();
  const rows = useBotRows();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const formatClock = (epochMs: number) =>
    formatShortTimestamp(new Date(epochMs).toISOString(), timestampFormat);
  const progress = useProgress();
  const answerProgress = useAnswerProgress();
  const home = useHomeBriefing({
    feed,
    progress,
    bots: rows,
    nowMs,
    update: commands.update,
    answerProgress,
  });
  const { briefing, order } = home;
  const [front] = order;
  const [allTasks, setAllTasks] = useState(false);
  const [allProgress, setAllProgress] = useState(false);

  // A link to a question brings its bot to the front; every other card scrolls into view by id.
  const linked = useLocation({ select: (location) => location.hash });
  const [shownLink, setShownLink] = useState("");
  const linkedBot =
    linked === "" || linked === shownLink
      ? undefined
      : order.find((bot) =>
          bot.asks.some((ask) => ask.type === "card" && homeFeedCardAnchor(ask.entry) === linked),
        );
  if (linkedBot !== undefined) {
    setShownLink(linked);
    home.ask(linkedBot.key);
  }

  const actions: HomeCardActions = { update: commands.update, hide: commands.hide, openBot };
  const bots = new Map(rows.map((row) => [row.key, row]));
  const botOf = (entry: HomeFeedEntry) =>
    bots.get(`${entry.environmentId}:${entry.card.projectId}`) ?? null;
  const openAsk = (bot: LineBot, ask: Ask) => {
    if (bot.bot === null) return;
    void openBot(
      ask.type === "conversation"
        ? { ...bot.bot, mainThreadId: ask.waiting.threadId }
        : ask.type === "progress"
          ? { ...bot.bot, mainThreadId: progressConversationId(ask.entry.item, bot.bot) }
          : bot.bot,
    );
  };
  const next =
    feed.nextRefreshAt === null ? null : nextCheckInLabel(feed.nextRefreshAt, nowMs, formatClock);
  const askNow =
    feed.refreshableEnvironmentIds.length === 0
      ? null
      : async () => {
          const pinged = await commands.refresh(feed.refreshableEnvironmentIds);
          if (pinged === null) return;
          // Cards arrive a minute later as bots reply, so say that something happened.
          toastManager.add({
            type: "success",
            title:
              pinged === 0
                ? "Bots were asked moments ago"
                : `Asked ${pinged} ${pinged === 1 ? "bot" : "bots"} for updates`,
          });
        };
  const working = workingLabel(briefing.working.map((bot) => bot.name));
  const tasks =
    allTasks || briefing.tasks.length <= FOLDED_TASKS + 1
      ? briefing.tasks
      : briefing.tasks.slice(0, FOLDED_TASKS);
  const progressList = listProgress(briefing.progress);
  const openWork = progressList?.rows ?? [];
  const work = allProgress ? openWork : foldProgress(openWork);
  const progressRow = (entry: ProgressEntry) => (
    <HomeProgressRow
      key={progressEntryKey(entry)}
      entry={entry}
      bot={bots.get(`${entry.environmentId}:${entry.item.projectId}`) ?? null}
      nowMs={nowMs}
      formatClock={formatClock}
    />
  );
  const inFlight = progressSummary(briefing.progress);
  const shelf = useArtifactShelf(rows);
  const hasNews = briefing.notes.length + briefing.tiles.length > 0;
  const hasAside = hasNews || shelf.length > 0;
  const settled = feed.loaded || feed.entries.length > 0;

  return (
    <ScrollArea className="@container/home min-h-0 flex-1">
      <div
        className={cn(
          "mx-auto grid w-full max-w-xl gap-x-14 gap-y-10 px-5 pt-3 pb-20 sm:px-8",
          hasAside &&
            "@min-[60rem]/home:max-w-6xl @min-[60rem]/home:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]",
        )}
      >
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-label="Waiting for you">
            <Headline
              nowMs={nowMs}
              title={
                rows.length === 1 && front === undefined && rows[0]!.lastMessagePreview === null
                  ? `Meet ${rows[0]!.name}`
                  : homeHeadline(order.map((bot) => bot.bot?.name ?? "A bot"))
              }
              detail={
                (inFlight && <a href={`#${IN_PROGRESS_ID}`}>{inFlight.label}</a>) ??
                working ??
                (next === null ? "Check-ins are off" : front ? `Next check-in ${next}` : null)
              }
              working={inFlight?.moving ?? working !== null}
              controls={
                // Its label, not its hover box, lines up with the card below.
                <div className="-me-2.5">
                  <CheckInMenu environmentIds={feed.refreshableEnvironmentIds} onAskNow={askNow} />
                </div>
              }
            />
            {feed.errors.map((error) => (
              <p key={error.label} className="mt-2 text-muted-foreground text-sm">
                {error.label}: {error.message}
              </p>
            ))}
            {!settled ? null : front ? (
              <div className="mt-1">
                <WaitingLine
                  order={order}
                  answered={home.answering?.phase === "sent"}
                  questionOf={(bot) => askTitle(bot.asks[0])}
                  onSelect={(bot, isFront) => {
                    if (home.answering !== null) return;
                    if (isFront) openAsk(bot, bot.asks[0]);
                    else home.ask(bot.key);
                  }}
                />
                <HomeAskCard
                  order={[front, ...order.slice(1)]}
                  answering={home.answering}
                  actions={actions}
                  onAnswer={(ask, response, text) => void home.answer(ask, response, text)}
                  onOpen={openAsk}
                  onPass={home.pass}
                />
              </div>
            ) : (
              <div className="mt-6">
                <CrewLine bots={rows} onSelect={(row) => void openBot(row)} />
                <RestCard rows={rows} next={next} onAskNow={askNow} onOpenBot={openBot} />
              </div>
            )}
          </section>
          {progressList ? (
            <Section title={progressList.title} id={IN_PROGRESS_ID}>
              {work.length > 0 ? (
                <ul className="flex flex-col gap-0.5">{work.map(progressRow)}</ul>
              ) : null}
              {work.length < openWork.length ? (
                <div className="mt-1 ps-6">
                  <Button variant="ghost-muted" size="sm" onClick={() => setAllProgress(true)}>
                    Show {openWork.length - work.length} more
                  </Button>
                </div>
              ) : null}
              {progressList.finished.length > 0 ? (
                <ul className="flex flex-col gap-0.5">
                  <HomeFinishedRows entries={progressList.finished} renderRow={progressRow} />
                </ul>
              ) : null}
            </Section>
          ) : null}
          {tasks.length > 0 ? (
            <Section title="To do">
              <ul className="flex flex-col gap-0.5">
                {tasks.map((task) => (
                  <HomeTaskRow
                    key={entryKey(task.entry)}
                    task={task}
                    bot={botOf(task.entry)}
                    actions={actions}
                    nowMs={nowMs}
                    formatClock={formatClock}
                  />
                ))}
              </ul>
              {tasks.length < briefing.tasks.length ? (
                <div className="mt-1 ps-6">
                  <Button variant="ghost-muted" size="sm" onClick={() => setAllTasks(true)}>
                    Show {briefing.tasks.length - tasks.length} more
                  </Button>
                </div>
              ) : null}
            </Section>
          ) : null}
        </div>
        {hasAside ? (
          <div className="flex min-w-0 flex-col gap-10 @min-[60rem]/home:pt-6">
            {hasNews ? (
              <Section title="Good to know">
                {briefing.tiles.length > 0 ? (
                  <ul className="mt-1 mb-2 grid grid-cols-2 gap-2.5 only:mb-0">
                    {briefing.tiles.map((entry) => (
                      <HomeTile
                        key={entryKey(entry)}
                        entry={entry}
                        bot={botOf(entry)}
                        actions={actions}
                      />
                    ))}
                  </ul>
                ) : null}
                {briefing.notes.length > 0 ? (
                  <ul className="flex flex-col gap-0.5">
                    {briefing.notes.map((entry) => (
                      <HomeNoteRow
                        key={entryKey(entry)}
                        entry={entry}
                        bot={botOf(entry)}
                        actions={actions}
                      />
                    ))}
                  </ul>
                ) : null}
              </Section>
            ) : null}
            {shelf.length > 0 ? (
              <Section
                title="Artifacts"
                action={
                  <Link
                    to="/artifacts"
                    className="rounded-md px-1 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    See all
                  </Link>
                }
              >
                <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-5">
                  {shelf.map(({ environmentId, artifact, bot }) => (
                    <li key={`${environmentId}:${artifact.id}`} className="min-w-0">
                      <ArtifactTile environmentId={environmentId} artifact={artifact} bot={bot} />
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </div>
        ) : null}
      </div>
    </ScrollArea>
  );
}

/** The pages worth reopening: pinned ones, then whatever changed last. */
function useArtifactShelf(rows: ReadonlyArray<BotRow>) {
  const bots = new Map(rows.map((row) => [row.key, row]));
  return useAllEnvironmentArtifacts()
    .flatMap(({ environmentId, artifacts }) =>
      artifacts.map((artifact) => ({
        environmentId,
        artifact,
        bot: bots.get(`${environmentId}:${artifact.projectId}`) ?? null,
      })),
    )
    .sort((a, b) => compareArtifacts(a.artifact, b.artifact))
    .slice(0, SHELF_ARTIFACTS);
}

const headlineDate = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});

function Headline(props: {
  readonly nowMs: number;
  readonly title: string;
  readonly detail: ReactNode;
  readonly working: boolean;
  readonly controls: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="font-semibold text-muted-foreground text-sm">
          {headlineDate.format(new Date(props.nowMs))}
        </p>
        {/* Opening the page lands here: it names the page, and arrow keys scroll it. */}
        <h1
          tabIndex={-1}
          data-workspace-focus-default
          className="mt-0.5 text-balance font-bold text-4xl tracking-tight outline-none"
        >
          {props.title}
        </h1>
        {props.detail === null ? null : (
          <p className="mt-1.5 flex items-center gap-2 text-muted-foreground text-sm [&_a]:rounded-sm [&_a]:outline-none [&_a]:hover:text-foreground [&_a]:focus-visible:ring-2 [&_a]:focus-visible:ring-ring [&_a]:focus-visible:ring-inset">
            {props.working ? (
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-bot-working" />
            ) : null}
            {props.detail}
          </p>
        )}
      </div>
      <div className="shrink-0 pt-6">{props.controls}</div>
    </header>
  );
}

function Section(props: {
  readonly title: string;
  readonly id?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section id={props.id}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h2 className="font-bold text-xl tracking-tight">{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

function RestCard(props: {
  readonly rows: ReadonlyArray<BotRow>;
  readonly next: string | null;
  readonly onAskNow: (() => Promise<void>) | null;
  readonly onOpenBot: (row: BotRow) => unknown;
}) {
  const [asking, setAsking] = useState(false);
  const { onAskNow } = props;
  const [only] = props.rows;
  // A lone bot that has never said a word is somebody's first.
  const first = props.rows.length === 1 && only?.lastMessagePreview === null ? only : null;
  return (
    <div className="flex flex-col items-center rounded-3xl bg-card px-6 pt-8 pb-7 text-center text-card-foreground">
      <h2 className="font-bold text-xl tracking-tight">
        {first ? "Nothing to show yet" : "Nothing needs you"}
      </h2>
      <p className="mt-1 text-balance text-muted-foreground text-sm">
        {first
          ? `When ${first.name} has a question or a task for you, this is where it waits.`
          : props.next === null
            ? "Check-ins are off."
            : `Your bots check in again ${props.next}.`}
      </p>
      <div className="mt-5 empty:hidden">
        {first ? (
          <Button variant="contrast" onClick={() => void props.onOpenBot(first)}>
            Talk to {first.name}
          </Button>
        ) : onAskNow ? (
          <Button
            variant="secondary"
            disabled={asking}
            onClick={() => {
              setAsking(true);
              void onAskNow().finally(() => setAsking(false));
            }}
          >
            Ask them now
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** When the bots check in, and asking them now. */
function CheckInMenu(props: {
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly onAskNow: (() => Promise<void>) | null;
}) {
  const { onAskNow } = props;
  const { times, setTimes, editable } = useHomeFeedRefreshTimes(props.environmentIds);
  const schedule = checkInScheduleOf(times);
  const canSchedule = editable && schedule !== null;
  if (!canSchedule && onAskNow === null) return null;
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="sm" />}>
        <ClockIcon />
        Check-ins
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {onAskNow ? (
          <MenuItem onClick={() => void onAskNow()}>
            <RefreshCwIcon />
            Ask bots now
          </MenuItem>
        ) : null}
        {onAskNow && canSchedule ? <MenuSeparator /> : null}
        {canSchedule ? (
          <MenuRadioGroup
            value={schedule}
            onValueChange={(value) => {
              const next = CHECK_IN_SCHEDULES.find((entry) => entry.id === value);
              if (next && next.id !== schedule) void setTimes(next.times);
            }}
          >
            {CHECK_IN_SCHEDULES.map((entry) => (
              <MenuRadioItem key={entry.id} value={entry.id} closeOnClick>
                {entry.label}
                {entry.times.length > 0 ? (
                  <span className="ms-2 text-muted-foreground">{entry.times.join(", ")}</span>
                ) : null}
              </MenuRadioItem>
            ))}
            {schedule === "custom" ? (
              <MenuRadioItem value="custom" disabled>
                Custom ({times[0]?.join(", ")})
              </MenuRadioItem>
            ) : null}
          </MenuRadioGroup>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
