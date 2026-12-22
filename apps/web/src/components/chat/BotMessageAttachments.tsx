import { filePreviewKind } from "@t3tools/shared/filePreview";
import { use } from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { selectMessageImageResources } from "../../session-logic";
import {
  type ChatMessage,
  isFileAttachment,
  isImageAttachment,
  isVideoAttachment,
} from "../../types";
import { InlineAudioPreview } from "../files/InlineAudioPreview";
import { AttachmentImage } from "../media/AttachmentImage";
import { buildExpandedImagePreview } from "./ExpandedImagePreview";
import { TimelineRowCtx } from "./timelineRowContext";
import { MEDIA_EDGE_CLASS_NAME, UserFileCard, UserVideoAttachment } from "./TimelineUserMessageRow";

/** What a bot handed over, inside its bubble: files first, then pictures, as on the phone. */
export function BotMessageAttachments(props: { readonly message: ChatMessage }) {
  const ctx = use(TimelineRowCtx);
  const attachments = props.message.attachments ?? [];
  const resources = selectMessageImageResources(attachments);
  const urls = useAssetUrls(ctx.activeThreadEnvironmentId, resources);
  const urlById = new Map(
    resources.flatMap((resource, index) => {
      const url = urls[index];
      return url ? [[resource.attachmentId, url] as const] : [];
    }),
  );
  const images = attachments.filter(isImageAttachment).map((image) => {
    const previewUrl = urlById.get(image.id) ?? image.previewUrl;
    return previewUrl ? { ...image, previewUrl } : image;
  });
  const files = attachments.filter(isFileAttachment);
  const videos = files.filter(isVideoAttachment);
  const audio = files.filter(
    (file) => file.downloadable !== false && filePreviewKind(file) === "audio",
  );
  const documents = files.filter((file) => !videos.includes(file) && !audio.includes(file));
  return (
    <div className="flex flex-col items-start gap-2 pt-1.5 pb-1 first:pt-1">
      {documents.map((file) => (
        <UserFileCard key={file.id} file={file} copyMarkdown={undefined} nested />
      ))}
      {audio.map((file) => (
        <InlineAudioPreview
          key={file.id}
          name={file.name}
          variant="chip"
          environmentId={ctx.activeThreadEnvironmentId}
          resource={{
            _tag: "attachment",
            attachmentId: file.id,
            fileName: file.name,
            mimeType: file.mimeType,
            disposition: "inline",
          }}
          onOpen={() => ctx.onFileOpen(file)}
        />
      ))}
      {images.map((image) => (
        <button
          key={image.id}
          type="button"
          aria-label={`Preview ${image.name}`}
          className={cn(
            MEDIA_EDGE_CLASS_NAME,
            "block min-h-16 max-w-full cursor-zoom-in overflow-hidden rounded-xl",
          )}
          onClick={() => {
            const preview = buildExpandedImagePreview(images, image.id);
            if (preview) ctx.onImageExpand(preview);
          }}
        >
          {image.previewUrl ? (
            <AttachmentImage
              name={image.name}
              mimeType={image.mimeType}
              src={image.previewUrl}
              alt={image.name}
              decoding="async"
              loading="lazy"
              className="block h-56 w-auto min-w-24 max-w-full object-cover"
            />
          ) : (
            <span className="flex h-56 w-64 max-w-full items-center justify-center px-2 text-muted-foreground text-xs">
              {image.name}
            </span>
          )}
        </button>
      ))}
      {videos.map((file) => (
        <div key={file.id} className="w-80 max-w-full">
          <UserVideoAttachment file={file} standalone />
        </div>
      ))}
    </div>
  );
}
