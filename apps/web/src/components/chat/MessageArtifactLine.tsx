import type { MessageArtifact } from "@t3tools/shared/artifactAsk";
import { FileTextIcon } from "lucide-react";
import { use } from "react";

import { TimelineRowCtx } from "./timelineRowContext";

/** The artifact a message was written from, over its words; opens it where it stands now. */
export function MessageArtifactLine(props: { readonly about: MessageArtifact }) {
  const { onOpenArtifact } = use(TimelineRowCtx);
  const { artifactId, title } = props.about.artifact;
  const label = (
    <>
      <FileTextIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">About: {title}</span>
    </>
  );
  const className = "mb-0.5 flex max-w-full items-center gap-1.5 text-xs opacity-75";
  return onOpenArtifact ? (
    <button
      type="button"
      data-markdown-copy={props.about.source}
      className={`${className} cursor-pointer rounded-sm outline-none transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current`}
      onClick={() => onOpenArtifact(artifactId)}
    >
      {label}
    </button>
  ) : (
    <span data-markdown-copy={props.about.source} className={className}>
      {label}
    </span>
  );
}
