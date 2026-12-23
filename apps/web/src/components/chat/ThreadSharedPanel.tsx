import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import { FileIcon, ImageIcon, LinkIcon } from "lucide-react";
import { useState } from "react";

import { useSharedContentSummary } from "../../state/sharedContent";
import type { SharedContentTab } from "../sharedContent/SharedContentPage";
import { expandedSharedMedia, isSharedMedia } from "../sharedContent/sharedMedia";
import { SharedMediaTile } from "../sharedContent/SharedMediaTile";
import { useShowSharedMessage } from "../sharedContent/useShowSharedMessage";
import { ExpandedImageDialog } from "./ExpandedImageDialog";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";

const SHELF_SIZE = 4;

const KINDS = [
  { tab: "media", icon: ImageIcon, one: "photo or video", many: "photos and videos" },
  { tab: "file", icon: FileIcon, one: "file", many: "files" },
  { tab: "link", icon: LinkIcon, one: "link", many: "links" },
] as const;

/** The latest photos and videos shared with the bot, and the way to everything else. */
export function ThreadSharedPanel(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const { environmentId } = project;
  const summary = useSharedContentSummary(environmentId, project.id);
  const navigate = useNavigate();
  const showMessage = useShowSharedMessage(environmentId);
  const [openId, setOpenId] = useState<string | null>(null);
  const media = summary?.recentMedia.filter(isSharedMedia) ?? [];
  const kinds = KINDS.filter(({ tab }) => (summary?.counts[tab] ?? 0) > 0);
  if (summary === null || kinds.length === 0) return null;

  const openTab = (tab: SharedContentTab) =>
    void navigate({
      to: "/bots/$environmentId/$projectId/shared",
      params: { environmentId, projectId: project.id },
      search: { tab },
    });
  const openIndex = media.findIndex((item) => item.id === openId);
  return (
    <ThreadDetailsSection headingId="thread-details-shared-heading" title="Shared">
      {media.length > 0 ? (
        <ul className="m-0 grid list-none grid-cols-4 gap-1.5 p-0 px-2.5 pb-1.5">
          {media.slice(0, SHELF_SIZE).map((item) => (
            <li key={item.id} className="min-w-0">
              <SharedMediaTile
                environmentId={environmentId}
                item={item}
                onOpen={() => setOpenId(item.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col">
        {kinds.map(({ tab, icon: Icon, one, many }) => (
          <ThreadDetailsControl key={tab} part="row" variant="ghost" onClick={() => openTab(tab)}>
            <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            <span className="tabular-nums">
              {summary.counts[tab]} {summary.counts[tab] === 1 ? one : many}
            </span>
          </ThreadDetailsControl>
        ))}
      </div>
      {openIndex >= 0 ? (
        <ExpandedImageDialog
          preview={{
            index: openIndex,
            images: media.map((item) =>
              expandedSharedMedia(item, {
                environmentId,
                botName: project.title,
                onShowInConversation: () => {
                  setOpenId(null);
                  showMessage(item);
                },
              }),
            ),
          }}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </ThreadDetailsSection>
  );
}
