import type { ComponentType } from "react";
import type { FilePreviewItem } from "./FilePreviewModal.types";

export interface ImageGalleryPreviewProps {
  readonly source: FilePreviewItem;
  readonly gallery: readonly FilePreviewItem[];
  readonly onRequestClose: () => void;
}

/** Only iOS has a viewer that opens before its images resolve; elsewhere FilePreview shows them. */
export const ImageGalleryPreview = null as ComponentType<ImageGalleryPreviewProps> | null;
