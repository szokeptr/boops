import type { LinkPreview } from "@t3tools/contracts";
import { linkPreviewText, messagePreviewUrl } from "@t3tools/shared/linkPreview";
import { LinkIcon } from "lucide-react";
import { memo, use, useState } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { cn } from "~/lib/utils";
import { linkPreviewEnvironment } from "~/state/linkPreviews";
import { useEnvironmentQuery } from "~/state/query";

import { TimelineRowCtx } from "./timelineRowContext";

/** The card under a message for the one link it previews, or nothing. */
export const MessageLinkPreview = memo(function MessageLinkPreview(props: {
  readonly markdown: string;
}) {
  // A guest reads through their own route, which has no way to ask about a link.
  const guest = use(TimelineRowCtx).turnItemSource !== undefined;
  const url = guest ? null : messagePreviewUrl(props.markdown);
  return url === null ? null : <LinkPreviewCard key={url} url={url} />;
});

function LinkPreviewCard({ url }: { readonly url: string }) {
  const ctx = use(TimelineRowCtx);
  const openLink = useOpenLink(ctx.threadRef);
  const { data, error } = useEnvironmentQuery(
    linkPreviewEnvironment.preview({
      environmentId: ctx.activeThreadEnvironmentId,
      input: { url },
    }),
  );
  const settled = data !== null || error !== null;
  // Only an answer that arrives while the card is on screen fades in.
  const [settledAtMount] = useState(settled);
  const { title, source } = linkPreviewText(url, data);
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      // The message's own text is what a selection copies and what find looks through.
      data-markdown-copy=""
      data-link-preview=""
      data-thread-find-ignore
      className={cn(
        "relative my-1 flex h-14 min-w-[min(18rem,62cqw)] overflow-hidden rounded-lg bg-message-foreground/7 text-start text-message-foreground transition-colors hover:bg-message-foreground/12 focus-visible:outline-2 focus-visible:outline-ring",
        // A bubble holds the card's width; plain text on the page does not.
        !ctx.directMessage && "max-w-96",
      )}
      onClick={(event) => {
        if (event.button !== 0 || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void openLink(url, { event }).catch(() => window.open(url, "_blank", "noopener"));
      }}
    >
      <span aria-hidden className="size-14 shrink-0 bg-message-foreground/6" />
      <span
        // Without an answer yet the card stays blank for a moment, then shows the address alone.
        key={settled ? "settled" : "waiting"}
        className={cn(
          "absolute inset-0 flex items-center",
          !settledAtMount && "transition-opacity duration-200 starting:opacity-0",
          !settled && "delay-4000",
        )}
      >
        <span className="flex size-14 shrink-0 items-center justify-center">
          <PreviewImage image={data?.image ?? null} />
        </span>
        <span className="min-w-0 flex-1 px-2.5">
          <span className="line-clamp-2 text-xs leading-4 font-medium" dir="auto">
            {title}
          </span>
          {source === null ? null : (
            <span className="block truncate text-2xs leading-4 opacity-70">{source}</span>
          )}
        </span>
      </span>
    </a>
  );
}

function PreviewImage({ image }: { readonly image: LinkPreview["image"] }) {
  if (image === null) return <LinkIcon aria-hidden className="size-4 opacity-55" />;
  if (image.kind === "photo") {
    return <img src={image.dataUrl} alt="" draggable={false} className="size-full object-cover" />;
  }
  return (
    // A site's icon is drawn for a light tab; many are black on nothing.
    <span className="relative size-7 before:absolute before:inset-px before:rounded-sm before:bg-white">
      <img
        src={image.dataUrl}
        alt=""
        draggable={false}
        className="relative size-full rounded-md object-contain"
      />
    </span>
  );
}
