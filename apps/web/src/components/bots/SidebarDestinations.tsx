import { Link, useLocation } from "@tanstack/react-router";
import { HouseIcon, LayoutGridIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useBotRows } from "../../hooks/useBotRows";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useAllEnvironmentArtifacts } from "../../state/artifacts";
import { useHomeFeed } from "../../state/homeFeed";
import { homeWaitingBots } from "../homeFeed/useHomeBriefing";

const DESTINATION_CLASS_NAME =
  "flex h-9 w-full items-center gap-3 rounded-xl px-2 text-sm font-medium text-sidebar-foreground/85 outline-hidden transition-colors duration-150 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[active=true]:bg-sidebar-row-active data-[active=true]:text-sidebar-foreground data-[active=true]:shadow-xs";

/** The places that belong to no one bot, above the bots. */
export function SidebarDestinations(props: { readonly onNavigate: (() => void) | undefined }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const feed = useHomeFeed();
  const bots = useBotRows();
  const nowMinute = useNowMinute();
  const waiting = homeWaitingBots(feed.entries, bots, Date.parse(`${nowMinute}:00.000Z`)).size;
  const artifacts = useAllEnvironmentArtifacts();
  const artifactCount = artifacts.reduce((sum, { artifacts: list }) => sum + list.length, 0);
  const showArtifacts = artifacts.some((environment) => environment.allowed);
  return (
    <ul aria-label="Boops" className="mb-3 flex list-none flex-col gap-px">
      <Destination
        to="/"
        icon={HouseIcon}
        label="Home"
        description={waiting > 0 ? `${waiting} waiting for you` : null}
        active={pathname === "/"}
        onNavigate={props.onNavigate}
      >
        {waiting > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1.5 font-semibold text-black text-xs tabular-nums">
            {waiting}
          </span>
        ) : null}
      </Destination>
      {showArtifacts ? (
        <Destination
          to="/artifacts"
          icon={LayoutGridIcon}
          label="Artifacts"
          description={null}
          active={pathname.startsWith("/artifacts")}
          onNavigate={props.onNavigate}
        >
          {artifactCount > 0 ? (
            <span className="pe-1 text-sidebar-muted-foreground text-xs tabular-nums">
              {artifactCount}
            </span>
          ) : null}
        </Destination>
      ) : null}
    </ul>
  );
}

function Destination(props: {
  readonly to: "/" | "/artifacts";
  readonly icon: LucideIcon;
  readonly label: string;
  readonly description: string | null;
  readonly active: boolean;
  readonly onNavigate: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const Icon = props.icon;
  return (
    <li>
      <Link
        to={props.to}
        className={DESTINATION_CLASS_NAME}
        data-active={props.active}
        aria-current={props.active ? "page" : undefined}
        aria-label={props.description ? `${props.label}, ${props.description}` : props.label}
        onClick={props.onNavigate}
      >
        {/* As wide as a bot's avatar, so labels and bot names share an edge. */}
        <span className="flex w-11 shrink-0 justify-center">
          <Icon aria-hidden className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        {props.children}
      </Link>
    </li>
  );
}
