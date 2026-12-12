import type { AssetResource, EnvironmentId } from "@t3tools/contracts";
import { FileTextIcon } from "lucide-react";
import { useState } from "react";

import { useAssetUrls } from "~/assets/assetUrls";
import { cn } from "~/lib/utils";

export function thumbnailResource(attachmentId: string): AssetResource {
  return { _tag: "attachment", attachmentId };
}

/** One batched URL mint for a list's thumbnails, keyed by attachment id. */
export function useArtifactThumbnailUrls(
  environmentId: EnvironmentId,
  thumbnailIds: ReadonlyArray<string>,
): ReadonlyMap<string, string> {
  const urls = useAssetUrls(environmentId, thumbnailIds.map(thumbnailResource));
  const byId = new Map<string, string>();
  thumbnailIds.forEach((id, index) => {
    const url = urls[index];
    if (url) byId.set(id, url);
  });
  return byId;
}

/** A 4:3 capture of the page's top, or the file icon until one exists. */
export function ArtifactThumbnail(props: {
  readonly url: string | null;
  readonly className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = props.url !== null && props.url !== failedUrl ? props.url : null;
  return (
    <span
      className={cn(
        "relative block aspect-[4/3] shrink-0 overflow-hidden rounded-md border border-border bg-muted",
        props.className,
      )}
    >
      {url !== null ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover object-top"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <FileTextIcon className="size-4" />
        </span>
      )}
    </span>
  );
}
