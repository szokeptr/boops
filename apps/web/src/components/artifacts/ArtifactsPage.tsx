import type { ArtifactId, EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useBotRows } from "~/hooks/useBotRows";
import { cn } from "~/lib/utils";
import { useAllEnvironmentArtifacts, useArtifact } from "~/state/artifacts";

import { isElectron } from "../../env";
import { BotAvatar } from "../bots/BotAvatar";
import { useOpenBot } from "../bots/useBotRoster";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useArtifactFilterStore } from "../nav/artifactFilter";
import { useNavLayout } from "../nav/navLayout";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { ArtifactsEmpty, ArtifactsUnavailable, ArtifactViewerPanel } from "./ArtifactPanels";
import { compareArtifacts } from "./artifactThumbnails";
import { ArtifactTile } from "./ArtifactTile";

/** Every page every bot made, newest first, with the pinned ones in front. */
export function ArtifactsPage() {
  const environments = useAllEnvironmentArtifacts();
  const bots = new Map(useBotRows().map((row) => [row.key, row]));
  // The navigation options link here with a bot already picked.
  const classic = useNavLayout() === "classic";
  const linked = useArtifactFilterStore();
  const [own, setOwn] = useState<string | null>(null);
  const [botKey, setBotKey] = classic ? [own, setOwn] : [linked.botKey, linked.setBotKey];
  const [query, setQuery] = useState("");
  const allowed = environments.filter((environment) => environment.allowed);
  const entries = allowed
    .flatMap(({ environmentId, label, artifacts }) =>
      artifacts.map((artifact) => ({
        environmentId,
        artifact,
        botKey: `${environmentId}:${artifact.projectId}`,
        machine: allowed.length > 1 ? label : null,
      })),
    )
    .sort((a, b) => compareArtifacts(a.artifact, b.artifact));
  const makers = [...new Set(entries.map((entry) => entry.botKey))].flatMap((key) => {
    const bot = bots.get(key);
    return bot ? [{ bot, count: entries.filter((entry) => entry.botKey === key).length }] : [];
  });
  // A bot whose last page was deleted leaves its filter behind.
  const filter = makers.some(({ bot }) => bot.key === botKey) ? botKey : null;
  const needle = query.trim().toLowerCase();
  const shown = entries.filter(
    (entry) =>
      (filter === null || entry.botKey === filter) &&
      (needle === "" ||
        entry.artifact.title.toLowerCase().includes(needle) ||
        (bots.get(entry.botKey)?.name.toLowerCase().includes(needle) ?? false)),
  );
  const loaded = allowed.every((environment) => environment.loaded || environment.error !== null);

  return (
    <>
      <WorkspacePageHeader electron={isElectron} bare />
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-6xl flex-col px-5 pt-3 pb-20 sm:px-8">
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div>
              <h1
                tabIndex={-1}
                data-workspace-focus-default
                className="font-bold text-4xl tracking-tight outline-none"
              >
                Artifacts
              </h1>
              <p className="mt-1.5 text-muted-foreground text-sm">
                Pages your bots made, kept up to date and ready to reopen.
              </p>
            </div>
            {entries.length > 0 ? (
              <div className="w-60 max-w-full [--control-radius:var(--radius-full,9999px)]">
                <InputGroup>
                  <InputGroupAddon>
                    <SearchIcon />
                  </InputGroupAddon>
                  <InputGroupInput
                    type="search"
                    aria-label="Search artifacts"
                    placeholder="Search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </InputGroup>
              </div>
            ) : null}
          </header>
          {makers.length > 1 ? (
            <div role="group" aria-label="Filter by bot" className="mt-6 flex flex-wrap gap-1.5">
              <FilterChip pressed={filter === null} onPress={() => setBotKey(null)}>
                <span className="ps-1.5">All</span>
                <FilterCount>{entries.length}</FilterCount>
              </FilterChip>
              {makers.map(({ bot, count }) => (
                <FilterChip
                  key={bot.key}
                  pressed={filter === bot.key}
                  onPress={() => setBotKey(filter === bot.key ? null : bot.key)}
                >
                  <BotAvatar avatar={bot.avatar} name={bot.name} status="idle" size={24} />
                  <span className="max-w-40 truncate">{bot.name}</span>
                  <FilterCount>{count}</FilterCount>
                </FilterChip>
              ))}
            </div>
          ) : null}
          {environments.map((environment) =>
            environment.error === null ? null : (
              <p key={environment.environmentId} className="mt-6 text-muted-foreground text-sm">
                {environment.label}: {environment.error}
              </p>
            ),
          )}
          {allowed.length === 0 ? (
            <ArtifactsUnavailable />
          ) : shown.length > 0 ? (
            <ul className="mt-7 grid list-none grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-5 gap-y-8">
              {shown.map(({ environmentId, artifact, botKey: key, machine }) => (
                <li key={`${environmentId}:${artifact.id}`} className="min-w-0">
                  <ArtifactTile
                    environmentId={environmentId}
                    artifact={artifact}
                    bot={bots.get(key) ?? null}
                    machine={machine}
                  />
                </li>
              ))}
            </ul>
          ) : !loaded ? null : entries.length > 0 ? (
            <ArtifactsEmpty title="No matches" description="Try another name or bot." />
          ) : (
            <ArtifactsEmpty
              title="No artifacts yet"
              description="Ask a bot for a page, like a budget, a checklist or a plan, and it lands here. You can also save any page a bot shows in a conversation."
            />
          )}
        </div>
      </ScrollArea>
    </>
  );
}

function FilterChip(props: {
  readonly pressed: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      className={cn(
        "flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-1.5 pe-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.pressed
          ? "bg-foreground text-background"
          : "bg-foreground/5 text-foreground/80 hover:bg-foreground/10 hover:text-foreground",
      )}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  );
}

function FilterCount(props: { readonly children: ReactNode }) {
  return <span className="text-xs tabular-nums opacity-60">{props.children}</span>;
}

/** One artifact filling the page, with a way back to the gallery. */
export function ArtifactDetailPage(props: {
  readonly environmentId: EnvironmentId;
  readonly artifactId: ArtifactId;
}) {
  const navigate = useNavigate();
  const backToGallery = () => void navigate({ to: "/artifacts" });
  const layout = useNavLayout();
  const { artifact } = useArtifact(props.environmentId, props.artifactId);
  const openBot = useOpenBot();
  const bot =
    useBotRows().find(
      (row) => row.environmentId === props.environmentId && row.projectId === artifact?.projectId,
    ) ?? null;
  return (
    <ArtifactViewerPanel
      page
      environmentId={props.environmentId}
      artifactId={props.artifactId}
      onClose={backToGallery}
      // The navigation options have a back button, and list the maker beside the page.
      leading={
        layout !== "classic" ? undefined : (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="All artifacts"
                  onClick={backToGallery}
                />
              }
            >
              <ArrowLeftIcon />
            </TooltipTrigger>
            <TooltipPopup side="bottom">All artifacts</TooltipPopup>
          </Tooltip>
        )
      }
      maker={
        bot === null || layout !== "classic" ? undefined : (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  data-bot-greets=""
                  aria-label={`Open the conversation with ${bot.name}`}
                  className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-foreground/5 ps-1 pe-3 font-medium text-foreground/80 text-sm outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  onClick={() => void openBot(bot)}
                />
              }
            >
              <BotAvatar avatar={bot.avatar} name={bot.name} status="idle" size={24} />
              {bot.name}
            </TooltipTrigger>
            <TooltipPopup side="bottom">Open conversation</TooltipPopup>
          </Tooltip>
        )
      }
    />
  );
}
