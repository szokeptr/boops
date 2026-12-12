import type { ArtifactVersion, AssetResource, EnvironmentId } from "@t3tools/contracts";
import { Image } from "expo-image";
import { useRef } from "react";
import { View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { assetImageSource } from "../../lib/assetImageSource";
import { useAssetUrl, useRefreshAssetUrl } from "../../state/assets";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

/** The page's top as the server captured it for the current theme, or a placeholder until then. */
export function ArtifactThumbnail(props: {
  readonly environmentId: EnvironmentId;
  readonly thumbnails: ArtifactVersion["thumbnails"];
  readonly className?: string;
  readonly iconSize?: number;
}) {
  const appearance = useAppearancePreferences().themeAppearance;
  const attachmentId = props.thumbnails?.[appearance];
  const resource: AssetResource | null =
    attachmentId === undefined
      ? null
      : { _tag: "attachment", attachmentId, mimeType: "image/jpeg" };
  const uri = useAssetUrl(props.environmentId, resource);
  const refreshUrl = useRefreshAssetUrl(props.environmentId, resource);
  const retried = useRef(false);
  return (
    <View
      className={`items-center justify-center overflow-hidden bg-subtle ${props.className ?? ""}`}
      style={{ aspectRatio: 4 / 3 }}
    >
      <SymbolView
        name="doc.text"
        size={props.iconSize ?? 24}
        tintColorClassName="accent-icon-subtle"
        type="monochrome"
      />
      {resource !== null && uri !== null ? (
        <Image
          source={assetImageSource(props.environmentId, resource, uri)}
          cachePolicy="memory-disk"
          contentFit="cover"
          contentPosition="top"
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          onLoad={() => {
            retried.current = false;
          }}
          onError={() => {
            if (retried.current) return;
            retried.current = true;
            void refreshUrl();
          }}
        />
      ) : null}
    </View>
  );
}
