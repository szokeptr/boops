import {
  sharedContentResource,
  sharedVideoLength,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId } from "@t3tools/contracts";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { assetImageCacheKey } from "../../lib/assetImageSource";
import { cn } from "../../lib/cn";
import { useAssetUrlState } from "../../state/assets";
import type { SharedMediaItem } from "./sharedMedia";

const PLAY = { ios: "play.fill", android: "play_arrow" } as const;

/** A small still of a shared photo or video, filling whatever square holds it. */
export function SharedMediaThumbnail(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SharedMediaItem;
  /** `contain` shows the whole frame on nothing, as a stand-in for the video itself. */
  readonly fit?: "cover" | "contain";
}) {
  const { environmentId, item, fit = "cover" } = props;
  const { body } = item;
  const video = body.mediaType === "video";
  const resource = sharedContentResource({ threadId: item.threadId, body });
  const still = resource === null ? null : { ...resource, thumbnail: true as const };
  const asset = useAssetUrlState(environmentId, still);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const uri =
    body.source.type === "url"
      ? video
        ? null
        : body.source.url
      : asset._tag === "Success"
        ? asset.url
        : null;
  const cacheKey =
    still !== null && asset._tag === "Success"
      ? assetImageCacheKey(environmentId, still, asset.fileRevision)
      : undefined;
  const failed = asset._tag === "Failure" || (uri !== null && uri === failedUri);
  return (
    <View
      className={cn(
        "flex-1 items-center justify-center overflow-hidden",
        fit === "cover" && "bg-subtle",
      )}
      // A video without a still would otherwise look like an empty box.
      style={video && fit === "cover" ? { backgroundColor: "#262626" } : null}
    >
      {failed && !video ? (
        <SymbolView
          name="photo"
          size={22}
          tintColorClassName="accent-icon-subtle"
          type="monochrome"
        />
      ) : null}
      {uri !== null && !failed ? (
        <Image
          source={cacheKey === undefined ? { uri } : { uri, cacheKey }}
          recyclingKey={item.id}
          cachePolicy="memory-disk"
          contentFit={fit}
          transition={120}
          accessible={false}
          onError={() => setFailedUri(uri)}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {video && fit === "cover" ? (
        <View className="absolute inset-x-0 bottom-0 flex-row items-center gap-1 px-1.5 pb-1.5">
          <View className="flex-row items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5">
            <SymbolView name={PLAY} size={8} tintColor="#ffffff" type="monochrome" />
            {item.durationMs === null ? null : (
              <Text className="font-t3-medium text-[11px] tabular-nums text-white">
                {sharedVideoLength(item.durationMs)}
              </Text>
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}
