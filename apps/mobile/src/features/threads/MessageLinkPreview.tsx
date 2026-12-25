import type { EnvironmentId, LinkPreview } from "@t3tools/contracts";
import { linkPreviewText, messagePreviewUrl } from "@t3tools/shared/linkPreview";
import { Image } from "expo-image";
import { useContext, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { themeColorWithAlpha } from "../../lib/mobileTheme";
import { linkPreviewEnvironment } from "../../state/linkPreviews";
import { useEnvironmentQuery } from "../../state/query";
import { MarkdownImageAvailableWidthContext } from "./ThreadMarkdownImage";

/** Two lines of title and one of source; the same for every link, so nothing moves on arrival. */
const CARD_HEIGHT = 60;
const CARD_MIN_WIDTH = 268;
const ICON_SIZE = 30;
/** Larger text makes the card taller; its picture stops here, so the words keep their room. */
const PICTURE_MAX_WIDTH = 72;

interface MessageLinkPreviewProps {
  readonly markdown: string;
  readonly environmentId: EnvironmentId;
  /** The bubble's ink; the card tints itself from it so it reads on any bubble color. */
  readonly inkColor: string;
  readonly onLinkPress: ((href: string) => void) | undefined;
  /** For a message with no bubble to hold the card's width. */
  readonly maxWidth?: number;
}

/** The card under a message for the one link it previews, or nothing. */
export function MessageLinkPreview({ markdown, ...card }: MessageLinkPreviewProps) {
  const url = messagePreviewUrl(markdown);
  return url === null ? null : <LinkPreviewCard key={url} url={url} {...card} />;
}

function LinkPreviewCard(
  props: Omit<MessageLinkPreviewProps, "markdown"> & { readonly url: string },
) {
  const { url, inkColor, environmentId } = props;
  const { data, error } = useEnvironmentQuery(
    linkPreviewEnvironment.preview({ environmentId, input: { url } }),
  );
  const settled = data !== null || error !== null;
  // Only an answer that arrives while the card is on screen fades in.
  const [settledAtMount] = useState(settled);
  const { fontScale } = useWindowDimensions();
  const available = useContext(MarkdownImageAvailableWidthContext);
  const height = Math.round(CARD_HEIGHT * Math.max(1, fontScale));
  const pictureWidth = Math.min(height, PICTURE_MAX_WIDTH);
  const { title, source } = linkPreviewText(url, data);

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={source === null ? title : `${title}, ${source}`}
      onPress={() => props.onLinkPress?.(url)}
      className="mt-0.5 mb-[3px] overflow-hidden rounded-[10px] active:opacity-70"
      style={{
        height,
        minWidth: available > 0 ? Math.min(CARD_MIN_WIDTH, available) : CARD_MIN_WIDTH,
        maxWidth: props.maxWidth,
        backgroundColor: themeColorWithAlpha(inkColor, 0.07),
        borderCurve: "continuous",
      }}
    >
      <View
        style={{
          width: pictureWidth,
          height,
          backgroundColor: themeColorWithAlpha(inkColor, 0.06),
        }}
      />
      <Animated.View
        // Without an answer yet the card stays blank for a moment, then shows the address alone.
        key={settled ? "settled" : "waiting"}
        entering={settledAtMount ? undefined : FadeIn.duration(220).delay(settled ? 0 : 4000)}
        pointerEvents="none"
        className="flex-row items-center"
        style={StyleSheet.absoluteFill}
      >
        <View className="items-center justify-center" style={{ width: pictureWidth, height }}>
          <PreviewImage image={data?.image ?? null} inkColor={inkColor} />
        </View>
        <View className="min-w-0 flex-1 px-2.5">
          <Text
            numberOfLines={2}
            className="font-t3-medium text-[14px] leading-[17px]"
            style={{ color: inkColor }}
          >
            {title}
          </Text>
          {source === null ? null : (
            <Text
              numberOfLines={1}
              className="text-[12px] leading-[16px]"
              style={{ color: themeColorWithAlpha(inkColor, 0.7) }}
            >
              {source}
            </Text>
          )}
        </View>
      </Animated.View>
    </Pressable>
  );
}

function PreviewImage(props: { readonly image: LinkPreview["image"]; readonly inkColor: string }) {
  if (props.image === null) {
    return (
      <SymbolView
        name="link"
        size={18}
        tintColor={themeColorWithAlpha(props.inkColor, 0.55)}
        type="monochrome"
      />
    );
  }
  const source = { uri: props.image.dataUrl };
  if (props.image.kind === "photo") {
    return <Image source={source} contentFit="cover" style={{ width: "100%", height: "100%" }} />;
  }
  return (
    <View style={{ width: ICON_SIZE, height: ICON_SIZE }}>
      {/* A site's icon is drawn for a light tab; many are black on nothing. */}
      <View className="absolute inset-px rounded-md bg-white" />
      <Image source={source} contentFit="contain" style={{ flex: 1, borderRadius: 7 }} />
    </View>
  );
}
