import { Image } from "expo-image";

import type { FilePreviewItem } from "../components/FilePreviewModal.types";
import { assetImageCacheKey } from "./assetImageSource";

/**
 * The original behind an image the app has already shown. expo-image keeps the bytes it
 * downloaded, so opening one full screen needs neither a new signed URL nor a second download.
 */
export async function cachedImageFile(item: FilePreviewItem): Promise<string | null> {
  const key =
    item.imageCacheKey ??
    ("resource" in item
      ? assetImageCacheKey(item.environmentId, item.resource)
      : "uri" in item && /^https?:/i.test(item.uri)
        ? item.uri
        : undefined);
  if (key === undefined) return null;
  const path = await Image.getCachePathAsync(key).catch(() => null);
  return path === null ? null : `file://${encodeURI(path)}`;
}
