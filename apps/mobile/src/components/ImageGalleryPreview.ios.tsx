import { requireNativeModule } from "expo";
import { useEffect, useEffectEvent, useId, useState } from "react";

import { cachedImageFile } from "../lib/cachedImageFile";
import { filePreviewKey, filePreviewName } from "../lib/filePreviewGallery";
import { resolvePreviewItem } from "../lib/resolvePreviewItem";
import type { ImageGalleryPreviewProps } from "./ImageGalleryPreview";
import * as Dialog from "./ui/Dialog";

const NativeControls = requireNativeModule<{
  presentImages(
    names: readonly string[],
    sourceIdentifiers: readonly string[],
    selectedIndex: number,
    identifier: string,
  ): Promise<void>;
  setImage(identifier: string, index: number, uri: string | null): Promise<void>;
  dismissFile(identifier: string): Promise<void>;
}>("T3NativeControls");

/** Opens on the pixels in the chat at once; each original follows when it is found. */
export function ImageGalleryPreview(props: ImageGalleryPreviewProps) {
  const identifier = useId();
  // Frozen at opening; streaming messages must not reopen the viewer.
  const [{ items, selectedIndex }] = useState(() => {
    const items = props.gallery;
    const selected = filePreviewKey(props.source);
    return { items, selectedIndex: items.findIndex((item) => filePreviewKey(item) === selected) };
  });
  const onRequestClose = useEffectEvent(props.onRequestClose);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- presents the native image viewer and holds local file leases until it closes
  useEffect(() => {
    const controller = new AbortController();
    const leases: (() => void)[] = [];
    void NativeControls.presentImages(
      items.map(filePreviewName),
      items.map((item) => item.sourceIdentifier ?? ""),
      selectedIndex,
      identifier,
    )
      .catch(() => {
        if (!controller.signal.aborted)
          Dialog.alert("Could not open image", "Please try again in a moment.");
      })
      .finally(() => {
        if (!controller.signal.aborted) onRequestClose();
      });
    const find = async (index: number) => {
      const item = items[index]!;
      let uri = await cachedImageFile(item);
      if (uri === null) {
        const resolved = await resolvePreviewItem(item, controller.signal).catch(() => null);
        if (resolved?.dispose) {
          if (controller.signal.aborted) resolved.dispose();
          else leases.push(resolved.dispose);
        }
        // Resolving names the file's revision, which can turn out to be cached after all.
        uri = resolved && ((await cachedImageFile(resolved.source)) ?? resolved.source.uri);
      }
      if (!controller.signal.aborted) await NativeControls.setImage(identifier, index, uri);
    };
    void Promise.allSettled(items.map((_, index) => find(index)));
    return () => {
      controller.abort();
      for (const release of leases) release();
      void NativeControls.dismissFile(identifier).catch(() => undefined);
    };
  }, [identifier, items, selectedIndex]);

  return null;
}
