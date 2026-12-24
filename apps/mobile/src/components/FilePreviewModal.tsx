import * as Dialog from "./ui/Dialog";
import { useContext, useEffect, useEffectEvent, useState } from "react";

import {
  downloadAndShareAttachment,
  nativeViewerErrorMessage,
  shareLocalAttachment,
} from "../lib/attachmentDownload";
import { usePreviewPresentation } from "../lib/previewPresentation";
import {
  filePreviewGallery,
  filePreviewKey,
  filePreviewName,
  isVectorPreview,
} from "../lib/filePreviewGallery";
import { PreviewResolutionError, resolvePreviewItem } from "../lib/resolvePreviewItem";
import { FilePreviewGallery } from "./FilePreviewGallery";
import { FilePreview } from "./FilePreview";
import { ImageGalleryPreview } from "./ImageGalleryPreview";
import type { FilePreviewSource, ResolvedFilePreviewSource } from "./FilePreviewModal.types";

export type {
  FilePreviewItem,
  FilePreviewSource,
  ResolvedFilePreviewSource,
} from "./FilePreviewModal.types";

function ResolvedFilePreview(props: {
  readonly source: FilePreviewSource;
  readonly onRequestClose: () => void;
  readonly onOpenError?: (error: unknown) => void;
}) {
  // Freeze the group at opening; streaming messages and URL refreshes must not reopen the viewer.
  const [items] = useState(() => filePreviewGallery(props.source, []));
  const [selectedIndex] = useState(() =>
    items.findIndex((item) => filePreviewKey(item) === filePreviewKey(props.source)),
  );
  const [sources, setSources] = useState<readonly (ResolvedFilePreviewSource | null)[] | null>(
    () =>
      items.every((item) => "uri" in item)
        ? items.map((item) => ({ ...item, name: filePreviewName(item) }))
        : null,
  );
  const onResolutionError = useEffectEvent((error: PreviewResolutionError) => {
    if (props.onOpenError) props.onOpenError(error.cause);
    else Dialog.alert("Could not open preview", error.fallbackMessage);
    props.onRequestClose();
  });
  // Resolves once per presentation and holds local file leases until it closes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolves preview files and holds their local file leases until the preview closes
  useEffect(() => {
    if (items.every((item) => "uri" in item)) return;
    const controller = new AbortController();
    const resolving = Promise.allSettled(
      items.map((item, index) =>
        resolvePreviewItem(item, controller.signal).catch((error: unknown) => {
          // Only the image that was opened can fail the preview; a missing neighbor is left out.
          if (index === selectedIndex && !controller.signal.aborted) {
            controller.abort();
            onResolutionError(
              error instanceof PreviewResolutionError
                ? error
                : new PreviewResolutionError(error, "Try again."),
            );
          }
          throw error;
        }),
      ),
    );
    void resolving.then((settled) => {
      if (controller.signal.aborted) return;
      setSources(
        settled.map((item) => (item.status === "fulfilled" ? (item.value?.source ?? null) : null)),
      );
    });
    return () => {
      controller.abort();
      void resolving.then((settled) => {
        for (const item of settled) if (item.status === "fulfilled") item.value?.dispose?.();
      });
    };
  }, [items, selectedIndex]);
  const selected = sources?.[selectedIndex];
  if (!sources || !selected) return null;
  const onOpenError = (error: unknown) => {
    if (props.onOpenError) return props.onOpenError(error);
    Dialog.alert("Could not open preview", nativeViewerErrorMessage(error), [
      { text: "Cancel", style: "cancel" },
      ...(selected.kind === "document"
        ? [
            {
              text: "Save or share",
              onPress: () => {
                const input = {
                  attachment: {
                    name: filePreviewName(selected),
                    mimeType: selected.mimeType ?? "application/octet-stream",
                  },
                  signal: new AbortController().signal,
                };
                const sharing = /^(file|content):/.test(selected.uri)
                  ? shareLocalAttachment({ ...input, uri: selected.uri })
                  : downloadAndShareAttachment({ ...input, url: selected.uri });
                void sharing.catch(() => Dialog.alert("Could not share file", "Please try again."));
              },
            },
          ]
        : []),
    ]);
  };
  return (
    <FilePreview
      source={{ ...selected, gallery: sources.filter((source) => source !== null) }}
      onRequestClose={props.onRequestClose}
      onOpenError={onOpenError}
    />
  );
}

export function FilePreviewModal(props: {
  readonly source: FilePreviewSource | null;
  readonly onRequestClose: () => void;
  readonly onOpenError?: (error: unknown) => void;
}) {
  const group = useContext(FilePreviewGallery);
  const { source } = props;
  const key = source && filePreviewKey(source);
  usePreviewPresentation(key, props.onRequestClose);

  if (!source) return null;
  const gallery = filePreviewGallery(source, group);
  if (ImageGalleryPreview && source.kind === "image" && !isVectorPreview(source)) {
    return (
      <ImageGalleryPreview
        key={key}
        source={source}
        gallery={gallery.filter((item) => !isVectorPreview(item))}
        onRequestClose={props.onRequestClose}
      />
    );
  }
  return (
    <ResolvedFilePreview
      key={key}
      source={{ ...source, gallery: ImageGalleryPreview ? [source] : gallery }}
      onRequestClose={props.onRequestClose}
      {...(props.onOpenError ? { onOpenError: props.onOpenError } : {})}
    />
  );
}
