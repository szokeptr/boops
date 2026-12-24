import type {
  FilePreviewItem,
  ResolvedFilePreviewSource,
} from "../components/FilePreviewModal.types";
import { refreshAsset } from "../state/assets";
import { assetImageCacheKey } from "./assetImageSource";
import { filePreviewName } from "./filePreviewGallery";
import { loadLocalAttachmentPreview } from "./localAttachmentPreview";

export class PreviewResolutionError extends Error {
  constructor(
    override readonly cause: unknown,
    readonly fallbackMessage: string,
  ) {
    super(fallbackMessage, { cause });
  }
}

interface ResolvedPreviewItem {
  readonly source: ResolvedFilePreviewSource;
  readonly dispose?: () => void;
}

export async function resolvePreviewItem(
  item: FilePreviewItem,
  signal: AbortSignal,
): Promise<ResolvedPreviewItem | null> {
  const name = filePreviewName(item);
  if ("attachment" in item) {
    const file = await loadLocalAttachmentPreview(item.attachment, signal).catch(
      (error: unknown) => {
        throw new PreviewResolutionError(error, "Attach the file again and retry.");
      },
    );
    return file && { source: { ...item, name, uri: file.uri }, dispose: file.dispose };
  }
  if (!("environmentId" in item)) return { source: { ...item, name } };
  // Refresh expired URLs before handing them to Quick Look or ACTION_VIEW, which retain them.
  const asset = await refreshAsset(item.environmentId, item.resource, signal)
    .then((value) => {
      if (!value) throw new Error("Reconnect to this environment and try again.");
      return value;
    })
    .catch((error: unknown) => {
      throw new PreviewResolutionError(
        error,
        "Reconnect to this environment and try again. The file may have been moved or deleted.",
      );
    });
  return {
    source: {
      ...item,
      name,
      uri: asset.url + (item.srcFragment ?? ""),
      imageCacheKey: assetImageCacheKey(item.environmentId, item.resource, asset.fileRevision),
    },
  };
}
