import { MISSING_FILE_ACCESS_MESSAGE } from "@t3tools/client-runtime/state/assets";
import {
  galleryItems,
  sharedContentResource,
  sharedMediaLabel,
} from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { Image } from "expo-image";
import { useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";

import { MediaVideoPlayer } from "../../components/MediaVideoPlayer";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { assetImageCacheKey } from "../../lib/assetImageSource";
import { usePreviewPresentation } from "../../lib/previewPresentation";
import { useAssetUrlState, useRefreshAssetUrl } from "../../state/assets";
import { useMediaActions } from "../../state/mediaActions";
import { useSharedContent } from "../../state/sharedContent";
import {
  isSharedMedia,
  sharedActionsSource,
  sharedHeading,
  type SharedMediaItem,
} from "./sharedMedia";
import { SharedMediaThumbnail } from "./SharedMediaThumbnail";

const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;
const DISMISS_DISTANCE = 110;
const DISMISS_VELOCITY = 900;
/** Past the bottom of the tallest screen. */
const DISMISS_TRAVEL = 1_400;
const NEAR_END = 6;
const TOP_BAR = 52;
const BOTTOM_BAR = 64;

interface SharedMediaViewerProps {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly botName: string;
  /** What was on screen when one was picked; everything older follows. */
  readonly items: ReadonlyArray<SharedMediaItem>;
  readonly initialId: string;
  readonly onShowInConversation: (item: SharedMediaItem) => void;
  readonly onClose: () => void;
}

/** Shared photos and videos full screen: swipe through them, pull down to close. */
export function SharedMediaViewer(props: SharedMediaViewerProps) {
  usePreviewPresentation("shared-media", props.onClose);
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={props.onClose}
    >
      {/* The screen below counts its header as unsafe area; a full screen view has none. */}
      <SafeAreaProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <ViewerPages {...props} />
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </Modal>
  );
}

function ViewerPages(props: SharedMediaViewerProps) {
  const { environmentId, botName, onClose } = props;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [opened] = useState(props.items);
  const all = useSharedContent({ environmentId, projectId: props.projectId, kind: "media" });
  const items = galleryItems(opened, all.items.filter(isSharedMedia));
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      opened.findIndex((item) => item.id === props.initialId),
    ),
  );
  const [chrome, setChrome] = useState(true);
  const zoomOut = useRef(new Map<string, () => void>());
  const drag = useSharedValue(0);
  const zoomedIn = useSharedValue(false);
  const current = items[index];

  const close = useEffectEvent(onClose);
  const [pull] = useState(() =>
    Gesture.Pan()
      .maxPointers(1)
      .activeOffsetY(14)
      .failOffsetX([-14, 14])
      .onTouchesDown((_event, manager) => {
        // While a photo is zoomed in, a drag moves the photo.
        if (zoomedIn.get()) manager.fail();
      })
      .onUpdate((event) => {
        drag.set(Math.max(0, event.translationY));
      })
      .onEnd((event) => {
        if (drag.get() < DISMISS_DISTANCE && event.velocityY < DISMISS_VELOCITY) {
          drag.set(withSpring(0, { damping: 26, stiffness: 260 }));
          return;
        }
        drag.set(
          withTiming(DISMISS_TRAVEL, { duration: 220 }, () => {
            runOnJS(close)();
          }),
        );
      }),
  );
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, drag.get() / (height * 0.7)),
  }));
  const pagesStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: drag.get() },
      { scale: 1 - Math.min(0.14, drag.get() / (height * 3)) },
    ],
  }));
  const chromeStyle = useAnimatedStyle(() => ({
    opacity: withTiming(chrome ? 1 : 0, { duration: reduceMotion ? 0 : 160 }),
  }));
  const chromeDragStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, drag.get() / 60),
  }));

  const settleOn = (next: number) => {
    if (next === index || items[next] === undefined) return;
    if (current) zoomOut.current.get(current.id)?.();
    zoomedIn.set(false);
    setIndex(next);
    // A video's own controls need the bars around it.
    if (items[next].body.mediaType === "video") setChrome(true);
    if (next >= items.length - NEAR_END) all.loadMore();
  };

  if (current === undefined) return null;
  return (
    <>
      <StatusBar barStyle="light-content" hidden={!chrome} animated />
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }, backdropStyle]}
      />
      <GestureDetector gesture={pull}>
        <Animated.View style={[{ flex: 1 }, pagesStyle]}>
          <FlatList
            key={width}
            horizontal
            pagingEnabled
            data={items}
            keyExtractor={(item) => item.id}
            initialScrollIndex={index}
            getItemLayout={(_, at) => ({ length: width, offset: width * at, index: at })}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(event) =>
              settleOn(Math.round(event.nativeEvent.contentOffset.x / width))
            }
            renderItem={({ item }) =>
              item.body.mediaType === "video" ? (
                <VideoPage
                  environmentId={environmentId}
                  item={item}
                  active={item.id === current.id}
                  style={{
                    width,
                    height,
                    paddingTop: insets.top + TOP_BAR,
                    paddingBottom: insets.bottom + BOTTOM_BAR,
                  }}
                />
              ) : (
                <PhotoPage
                  environmentId={environmentId}
                  botName={botName}
                  item={item}
                  width={width}
                  height={height}
                  onZoomChange={(zoomed) => zoomedIn.set(zoomed)}
                  onTap={() => setChrome((shown) => !shown)}
                  onReady={(reset) => {
                    zoomOut.current.set(item.id, reset);
                    return () => zoomOut.current.delete(item.id);
                  }}
                />
              )
            }
          />
        </Animated.View>
      </GestureDetector>
      <Animated.View
        pointerEvents={chrome ? "box-none" : "none"}
        style={[StyleSheet.absoluteFill, chromeDragStyle]}
      >
        <Animated.View
          pointerEvents="box-none"
          style={[
            { flex: 1, justifyContent: "space-between", paddingTop: insets.top },
            { paddingBottom: Math.max(insets.bottom, 14) },
            chromeStyle,
          ]}
        >
          <Scrim edge="top" height={insets.top + TOP_BAR + 36} />
          <Scrim edge="bottom" height={insets.bottom + BOTTOM_BAR + 72} />
          <ViewerTopBar
            key={current.id}
            environmentId={environmentId}
            botName={botName}
            item={current}
            onClose={onClose}
          />
          <View pointerEvents="box-none" className="items-center gap-3 px-5">
            {current.body.caption === null || current.body.mediaType === "video" ? null : (
              <Text
                numberOfLines={3}
                className="text-center text-[15px] leading-5 text-white"
                style={{ textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 }}
              >
                {current.body.caption}
              </Text>
            )}
            <ViewerGlass style={{ borderRadius: 22 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => props.onShowInConversation(current)}
                className="h-11 flex-row items-center gap-2 px-4 active:opacity-60"
              >
                <SymbolView name="bubble.left" size={16} tintColor="#fff" type="monochrome" />
                <Text className="font-t3-medium text-[15px] text-white">Show in conversation</Text>
              </Pressable>
            </ViewerGlass>
          </View>
        </Animated.View>
      </Animated.View>
    </>
  );
}

/** Keeps white text readable over a bright photo that fills the screen. */
function Scrim(props: { readonly edge: "top" | "bottom"; readonly height: number }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        [props.edge]: 0,
        height: props.height,
        experimental_backgroundImage: `linear-gradient(to ${props.edge}, rgba(0,0,0,0) 0%, rgba(0,0,0,0.42) 45%, rgba(0,0,0,0.62) 100%)`,
      }}
    />
  );
}

function ViewerTopBar(props: {
  readonly environmentId: EnvironmentId;
  readonly botName: string;
  readonly item: SharedMediaItem;
  readonly onClose: () => void;
}) {
  const { item } = props;
  const { sender, when } = sharedHeading(item, props.botName);
  const { share, sharing } = useMediaActions(sharedActionsSource(props.environmentId, item));
  return (
    <View className="flex-row items-center gap-3 px-4" style={{ height: TOP_BAR }}>
      <ViewerIconButton label="Close" icon="xmark" onPress={props.onClose} />
      <View className="min-w-0 flex-1 items-center">
        <Text numberOfLines={1} className="font-t3-bold text-[15px] text-white">
          {sender}
        </Text>
        <Text numberOfLines={1} className="text-[12px] text-white/70">
          {when}
        </Text>
      </View>
      <ViewerIconButton
        label="Save or share"
        icon="square.and.arrow.up"
        busy={sharing}
        onPress={() => void share()}
      />
    </View>
  );
}

function ViewerIconButton(props: {
  readonly label: string;
  readonly icon: Parameters<typeof SymbolView>[0]["name"];
  readonly busy?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <ViewerGlass style={{ borderRadius: 22 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.label}
        disabled={props.busy}
        onPress={props.onPress}
        className="size-11 items-center justify-center active:opacity-60"
      >
        {props.busy ? (
          <AppActivityIndicator color="#ffffff" />
        ) : (
          <SymbolView name={props.icon} size={17} tintColor="#ffffff" type="monochrome" />
        )}
      </Pressable>
    </ViewerGlass>
  );
}

/** Dark glass whatever the app's theme, since what it sits on is black. */
function ViewerGlass(props: {
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) {
  const style = [{ overflow: "hidden" as const }, props.style];
  return Platform.OS === "ios" && isGlassEffectAPIAvailable() ? (
    <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={style}>
      {props.children}
    </GlassView>
  ) : (
    <View style={[style, { backgroundColor: "rgba(72,72,76,0.72)" }]}>{props.children}</View>
  );
}

function PhotoPage(props: {
  readonly environmentId: EnvironmentId;
  readonly botName: string;
  readonly item: SharedMediaItem;
  readonly width: number;
  readonly height: number;
  readonly onZoomChange: (zoomed: boolean) => void;
  readonly onTap: () => void;
  /** Hands over a way to zoom back out; returns the cleanup. */
  readonly onReady: (reset: () => void) => () => void;
}) {
  const { environmentId, item, width, height, onTap } = props;
  const { body } = item;
  const resource = sharedContentResource({ threadId: item.threadId, body });
  const asset = useAssetUrlState(environmentId, resource);
  const still = useAssetUrlState(
    environmentId,
    resource === null ? null : { ...resource, thumbnail: true },
  );
  const scroll = useRef<ScrollViewInstance>(null);
  const zoom = useRef(1);
  const [loaded, setLoaded] = useState(false);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const uri =
    body.source.type === "url" ? body.source.url : asset._tag === "Success" ? asset.url : null;
  const cacheKey =
    resource !== null && asset._tag === "Success"
      ? assetImageCacheKey(environmentId, resource, asset.fileRevision)
      : undefined;
  const failed = asset._tag === "Failure" || (uri !== null && uri === failedUri);

  const zoomTo = (
    rect: { x: number; y: number; width: number; height: number },
    animated: boolean,
  ) => scroll.current?.scrollResponderZoomTo({ ...rect, animated });
  const toggleZoom = useEffectEvent((x: number, y: number) => {
    if (zoom.current > 1.01) {
      zoomTo({ x: 0, y: 0, width, height }, true);
      return;
    }
    const size = { width: width / DOUBLE_TAP_ZOOM, height: height / DOUBLE_TAP_ZOOM };
    zoomTo({ x: x - size.width / 2, y: y - size.height / 2, ...size }, true);
  });
  const tapped = useEffectEvent(onTap);
  const [taps] = useState(() =>
    Gesture.Exclusive(
      Gesture.Tap()
        .enabled(Platform.OS === "ios")
        .numberOfTaps(2)
        .onEnd((event) => {
          runOnJS(toggleZoom)(event.x, event.y);
        }),
      Gesture.Tap().onEnd(() => {
        runOnJS(tapped)();
      }),
    ),
  );

  return (
    <View
      ref={() =>
        props.onReady(() => {
          if (zoom.current > 1.01) zoomTo({ x: 0, y: 0, width, height }, false);
        })
      }
      collapsable={false}
      accessible={!failed}
      accessibilityRole="image"
      accessibilityLabel={sharedMediaLabel(item, props.botName)}
      style={{ width, height }}
    >
      {failed ? (
        <View className="flex-1 items-center justify-center gap-3 px-10">
          <SymbolView name="photo" size={34} tintColor="#8e8e93" type="monochrome" />
          <Text className="text-center text-[15px] text-white/70">
            {asset._tag === "Failure" && asset.reason === "missing-file-access"
              ? MISSING_FILE_ACCESS_MESSAGE
              : "This photo could not be loaded. It may have been moved or deleted."}
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={scroll}
          style={{ width, height }}
          contentContainerStyle={{ width, height }}
          maximumZoomScale={MAX_ZOOM}
          minimumZoomScale={1}
          bouncesZoom
          centerContent
          alwaysBounceHorizontal={false}
          alwaysBounceVertical={false}
          contentInsetAdjustmentBehavior="never"
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(event) => {
            const next = event.nativeEvent.zoomScale ?? 1;
            const was = zoom.current > 1.01;
            zoom.current = next;
            if (was !== next > 1.01) props.onZoomChange(next > 1.01);
          }}
        >
          <GestureDetector gesture={taps}>
            <View collapsable={false} style={{ width, height }}>
              <Image
                source={uri === null ? null : cacheKey === undefined ? { uri } : { uri, cacheKey }}
                placeholder={still._tag === "Success" ? { uri: still.url } : null}
                placeholderContentFit="contain"
                contentFit="contain"
                cachePolicy="memory-disk"
                transition={100}
                accessible={false}
                onLoad={() => setLoaded(true)}
                onError={() => setFailedUri(uri)}
                style={StyleSheet.absoluteFill}
              />
              {loaded ? null : (
                <View pointerEvents="none" className="flex-1 items-center justify-center">
                  <AppActivityIndicator color="#ffffff" accessibilityLabel="Loading photo" />
                </View>
              )}
            </View>
          </GestureDetector>
        </ScrollView>
      )}
    </View>
  );
}

function VideoPage(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SharedMediaItem;
  readonly active: boolean;
  readonly style: StyleProp<ViewStyle>;
}) {
  const { environmentId, item, active } = props;
  const { body } = item;
  const resource = sharedContentResource({ threadId: item.threadId, body });
  const asset = useAssetUrlState(environmentId, resource);
  const refresh = useRefreshAssetUrl(environmentId, resource);
  const direct = body.source.type === "url" ? body.source.url : null;
  const uri = direct ?? (asset._tag === "Success" ? asset.url : null);
  const [started, setStarted] = useState(false);
  if (!active && started) setStarted(false);
  return (
    <View style={props.style}>
      <View className="flex-1">
        {active ? (
          <MediaVideoPlayer
            uri={uri}
            {...(direct === null ? { resolvePlaybackUri: refresh } : {})}
            name={body.name}
            thumbnailKey={`shared-video:${environmentId}:${item.id}`}
            unavailable={asset._tag === "Failure"}
            expanded
            autoPlay
            visible
            borderRadius={0}
            onPlaybackStart={() => setStarted(true)}
          />
        ) : null}
        {started || asset._tag === "Failure" ? null : (
          // Until it plays, so a swipe never lands on a black screen.
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <SharedMediaThumbnail environmentId={environmentId} item={item} fit="contain" />
          </View>
        )}
      </View>
    </View>
  );
}
