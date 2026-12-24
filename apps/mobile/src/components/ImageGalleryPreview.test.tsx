import { EnvironmentId } from "@t3tools/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { FilePreviewItem } from "./FilePreviewModal.types";

const harness = vi.hoisted(() => ({
  calls: [] as unknown[][],
  cached: new Map<string, string>(),
  refresh: vi.fn<(environmentId: string, resource: { attachmentId: string }) => Promise<unknown>>(),
}));
vi.mock("expo", () => ({
  requireNativeModule: () => ({
    presentImages: (...args: unknown[]) => {
      harness.calls.push(["present", args[0], args[2]]);
      return new Promise(() => {});
    },
    setImage: async (_identifier: string, index: number, uri: string | null) => {
      harness.calls.push(["set", index, uri]);
    },
    dismissFile: async () => {},
  }),
}));
vi.mock("expo-image", () => ({
  Image: { getCachePathAsync: async (key: string) => harness.cached.get(key) ?? null },
}));
vi.mock("../state/assets", () => ({ refreshAsset: harness.refresh }));
vi.mock("../lib/localAttachmentPreview", () => ({}));
vi.mock("./ui/Dialog", () => ({}));

import { assetImageCacheKey } from "../lib/assetImageSource";
import { ImageGalleryPreview } from "./ImageGalleryPreview.ios";

it("opens at once and fills in each image, cached or not, without waiting for the others", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const environmentId = EnvironmentId.make("test");
  const image = (id: string): FilePreviewItem => ({
    kind: "image",
    name: `${id}.png`,
    environmentId,
    resource: { _tag: "attachment", attachmentId: id, fileName: `${id}.png` },
  });
  const [tapped, remote, missing] = [image("tapped"), image("remote"), image("missing")];
  harness.cached.set(
    assetImageCacheKey(environmentId, { _tag: "attachment", attachmentId: "tapped" })!,
    "/cache/a b.png",
  );
  let answer = (_asset: unknown) => {};
  harness.refresh.mockImplementation((_environment, resource) =>
    resource.attachmentId === "missing"
      ? Promise.resolve(null)
      : new Promise((resolve) => (answer = resolve)),
  );
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () =>
      root.render(
        <ImageGalleryPreview
          source={tapped}
          gallery={[missing, tapped, remote]}
          onRequestClose={() => {}}
        />,
      ),
    );
    expect(harness.calls[0]).toEqual(["present", ["missing.png", "tapped.png", "remote.png"], 1]);
    expect(harness.calls).toContainEqual(["set", 1, "file:///cache/a%20b.png"]);
    expect(harness.calls).toContainEqual(["set", 0, null]);
    expect(harness.calls).toHaveLength(3);
    expect(harness.refresh.mock.calls.map(([, resource]) => resource.attachmentId)).not.toContain(
      "tapped",
    );

    await act(async () => answer({ url: "https://x.test/remote.png" }));
    expect(harness.calls.at(-1)).toEqual(["set", 2, "https://x.test/remote.png"]);
  } finally {
    await act(async () => root.unmount());
  }
});
