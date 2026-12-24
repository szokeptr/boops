import {
  arrangeRequests,
  isRequest,
  type PillKind,
  PILL_SPRING,
} from "@t3tools/client-runtime/state/pill";
import { GlassContainer, GlassView } from "expo-glass-effect";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { ControlPill } from "../../../components/ui/ControlPill";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { PillClock } from "./PillClock";

export interface PillAction {
  readonly label: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

/** One thing the pill can say, as its face or as a row behind another face. */
export interface PillState {
  readonly kind: PillKind;
  /** The pill cross-fades when this changes; the same id updates in place. */
  readonly id: string;
  readonly icon?: ReactNode;
  readonly label: string;
  /** Quieter text after the label; an open card says it in full instead. */
  readonly detail?: string | null | undefined;
  readonly clock?: Parameters<typeof PillClock>[0] | undefined;
  readonly action?: PillAction | null | undefined;
  readonly onDismiss?: (() => void) | undefined;
  /** What the pill opens into, above its face. */
  readonly card?: ReactNode;
  /** A question opens by itself and waits; anything else opens when tapped. */
  readonly asks?: boolean;
  /** Goes somewhere instead of opening a card. */
  readonly onPress?: (() => void) | undefined;
  /** Replaces icon, label and detail, such as a waveform. */
  readonly face?: ReactNode;
  readonly accessibilityLabel?: string;
  /** Spoken when the state appears: news the user did not ask for or waits on. */
  readonly announce?: boolean;
}

const PILL_HEIGHT = 40;
/** The composer keeps this much of its own room above its surface. */
const COMPOSER_CAPSULE_INSET = 6;
const PILL_GAP = 8;
const PILL_BOTTOM = PILL_GAP - COMPOSER_CAPSULE_INSET;
/** Room the conversation always leaves for the pill, so it comes and goes without moving a message. */
export const PILL_ROOM = PILL_BOTTOM + PILL_HEIGHT + 6;

const SPRING = { ...PILL_SPRING, reduceMotion: ReduceMotion.System } as const;
const FADE_TIMING = {
  duration: 200,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;
const FACE_ENTERING = FadeIn.duration(200).delay(70).reduceMotion(ReduceMotion.System);
const FACE_EXITING = FadeOut.duration(110).reduceMotion(ReduceMotion.System);
const ARROW_GAP = 14;
const ARROW_SHIFT = (ARROW_GAP + PILL_HEIGHT) / 2;
const CARD_MAX_WIDTH = 380;

// Expo reapplies glass after layout or reattachment, restoring material UIKit can lose behind visible labels.
const UniwindGlassView = withUniwind(GlassView, { style: { fromClassName: "className" } });
const UniwindGlassContainer = withUniwind(GlassContainer, {
  style: { fromClassName: "className" },
});
const AnimatedGlassView = Animated.createAnimatedComponent(UniwindGlassView);

/** A size as measured; sub-point changes are rounding, not something to spring to. */
function useMeasured(initial: number) {
  const [size, setSize] = useState(initial);
  const measure = (next: number) =>
    setSize((current) => (Math.abs(current - next) < 1 ? current : next));
  return [size, measure] as const;
}

interface PillToggle {
  readonly id: string;
  readonly open: boolean;
  readonly asks: boolean;
}

export function PillRow(props: {
  readonly icon?: ReactNode;
  readonly label: string;
  readonly detail?: string | null | undefined;
  readonly trailing?: ReactNode;
  readonly onPress?: (() => void) | undefined;
}) {
  const content = (
    <>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="w-5 items-center justify-center"
      >
        {props.icon}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="font-t3-medium text-sm text-foreground" numberOfLines={2}>
          {props.label}
        </Text>
        {props.detail ? (
          <Text className="text-xs text-foreground-muted" numberOfLines={2}>
            {props.detail}
          </Text>
        ) : null}
      </View>
      {props.trailing}
    </>
  );
  const className = "min-h-10 flex-row items-center gap-2.5 rounded-2xl px-2 py-1.5";
  return props.onPress ? (
    <Pressable
      accessibilityRole="button"
      className={`${className} active:bg-subtle`}
      onPress={props.onPress}
    >
      {content}
    </Pressable>
  ) : (
    <View className={className}>{content}</View>
  );
}

export function PillActionButton(props: { readonly action: PillAction }) {
  const { action } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.accessibilityLabel ?? action.label}
      accessibilityState={{ disabled: action.disabled === true }}
      disabled={action.disabled}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      onPress={action.onPress}
      className="h-7 shrink-0 justify-center rounded-full bg-foreground/8 px-3 active:opacity-60 disabled:opacity-50"
    >
      <Text className="font-t3-medium text-xs text-foreground" numberOfLines={1}>
        {action.label}
      </Text>
    </Pressable>
  );
}

function DismissButton(props: { readonly onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Dismiss"
      hitSlop={10}
      onPress={props.onPress}
      className="h-7 w-6 shrink-0 items-center justify-center active:opacity-60"
    >
      <SymbolView name="xmark" size={11} tintColorClassName="accent-icon-muted" type="monochrome" />
    </Pressable>
  );
}

function Face(props: {
  readonly state: PillState;
  readonly open: boolean;
  readonly opens: boolean;
  /** Its card waits for an answer rather than informs. */
  readonly asks: boolean;
  readonly onToggle: () => void;
}) {
  const { state, open, opens } = props;
  const reducedMotion = useReducedMotion();
  const pressable = opens || state.onPress !== undefined;
  const detail = open && opens ? null : state.detail;
  const trailing = state.action != null || state.onDismiss !== undefined;
  const spoken = state.accessibilityLabel ?? [state.label, state.detail].filter(Boolean).join(", ");
  return (
    <View className="flex-row items-center" style={{ height: PILL_HEIGHT }}>
      <Pressable
        accessible
        accessibilityLabel={spoken}
        accessibilityRole={pressable ? "button" : "text"}
        {...(opens ? { accessibilityState: { expanded: open } } : {})}
        disabled={!pressable}
        hitSlop={{ top: 4, bottom: 2 }}
        onPress={opens ? props.onToggle : state.onPress}
        className={`h-full shrink flex-row items-center gap-2 pl-3.5 active:opacity-60 ${trailing ? "pr-2.5" : "pr-4"}`}
      >
        {state.face ?? (
          <>
            {state.icon}
            <Animated.View
              key={state.label}
              className="shrink"
              entering={reducedMotion ? undefined : FACE_ENTERING}
              exiting={reducedMotion ? undefined : FACE_EXITING}
            >
              <Text className="font-t3-medium text-sm text-foreground" numberOfLines={1}>
                {state.label}
              </Text>
            </Animated.View>
            {detail ? (
              <Text className="shrink-[1000000] text-sm text-foreground-muted" numberOfLines={1}>
                {detail}
              </Text>
            ) : null}
          </>
        )}
        {state.clock ? <PillClock {...state.clock} /> : null}
        {opens && (props.asks || state.detail) ? (
          <SymbolView
            name={open ? "chevron.down" : "chevron.up"}
            size={10}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
        ) : null}
      </Pressable>
      {trailing ? (
        <View className="shrink-0 flex-row items-center gap-1 pr-2">
          {state.action ? <PillActionButton action={state.action} /> : null}
          {state.onDismiss ? <DismissButton onPress={state.onDismiss} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The pill above the composer: one floating capsule for everything live in a conversation. It is
 * laid out over the conversation, so it can come, go and grow without moving a message.
 */
export function PillShell(props: {
  readonly colorScheme: "light" | "dark";
  readonly face: PillState | null;
  readonly behind: ReadonlyArray<PillState>;
  /** The request whose card is open, by the id of its state. */
  readonly front: string | null;
  readonly onFront: (id: string) => void;
  /** What the header, the keyboard and the composer leave for an open card. */
  readonly cardMaxHeight: number;
  /** The keyboard types into the card, whose field stays in view as the card makes way. */
  readonly typing: boolean;
  /** Buttons that share the capsule, such as the queue; each brings its own divider. */
  readonly segments: ReactNode;
  readonly showScrollToEnd: boolean;
  readonly onScrollToEnd: () => void;
  /** Lifts the pill over whatever covers its place, such as the mention list. */
  readonly lift: SharedValue<number>;
  /**
   * Follows the height of an open card that asks something. What it asks about is at the end of
   * the conversation, so there the conversation makes room.
   */
  readonly askCoverage: SharedValue<number>;
  /** On the screen in front, so a conversation under it stays quiet. */
  readonly speaks: boolean;
}) {
  const { segments } = props;
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [overlayWidth, setOverlayWidth] = useState(windowWidth);
  const [toggle, setToggle] = useState<PillToggle | null>(null);
  const [rowWidth, measureRow] = useMeasured(0);
  const [cardHeight, measureCard] = useMeasured(0);

  // What the pill said last stays in it while it fades out. A label may have moved on by then,
  // which a fade does not show; keeping up with it would render everything twice.
  const cardScroll = useRef<ScrollViewInstance>(null);
  const shown = arrangeRequests(props, props.front);
  const visible = shown.face !== null || segments !== null;
  const [last, setLast] = useState({ ...shown, segments });
  const lastId = last.face?.id;
  const faceId = shown.face?.id;
  const segmentsChanged = (last.segments === null) !== (segments === null);
  if (visible && (lastId !== faceId || segmentsChanged)) {
    setLast({ ...shown, segments });
  }
  const { face, request, behind } = visible ? shown : last;
  const shownSegments = visible ? segments : last.segments;
  // The open request keeps its card under a face that presses more, such as dictation.
  const carded = request ?? face;
  const asks = carded?.asks === true;
  // What someone opened or closed by hand holds for that card alone, not for its next turn. A
  // request keeps its choice while another one is in front.
  if (toggle !== null && toggle.id !== carded?.id && !toggle.asks) setToggle(null);

  const spoken =
    props.speaks && shown.face?.announce === true
      ? [shown.face.label, shown.face.detail].filter(Boolean).join(", ")
      : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells VoiceOver and TalkBack about a state that appeared by itself
  useEffect(() => {
    if (spoken !== null) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  const opens = carded !== null && (carded.card != null || behind.length > 0);
  const open = visible && opens && (toggle?.id === carded.id ? toggle.open : asks);
  // An open card takes the whole width; the arrow comes back with the small pill.
  const showScrollToEnd = props.showScrollToEnd && !open;
  const maxWidth = Math.min(overlayWidth, windowWidth) - 24;
  const rowMaxWidth = maxWidth - (showScrollToEnd ? PILL_HEIGHT + ARROW_GAP : 0);
  const cardWidth = Math.min(rowMaxWidth, CARD_MAX_WIDTH);
  const width = open ? Math.max(cardWidth, rowWidth) : rowWidth;
  const height = PILL_HEIGHT + (open ? cardHeight : 0);

  const measured = rowWidth > 0;
  const frameWidth = useDerivedValue(
    () => (measured ? withSpring(visible ? width : width * 0.7, SPRING) : 0),
    [measured, visible, width],
  );
  const frameHeight = useDerivedValue(() => withSpring(height, SPRING), [height]);
  const { askCoverage } = props;
  const askHeight = open && asks ? cardHeight : 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- springs the shared value the feed's inset reads when a question opens, grows or closes
  useEffect(() => {
    askCoverage.set(withSpring(askHeight, SPRING));
  }, [askCoverage, askHeight]);
  const showField = () => {
    if (props.typing) cardScroll.current?.scrollToEnd({ animated: true });
  };
  const frameStyle = useAnimatedStyle(() => ({
    width: frameWidth.value,
    height: frameHeight.value,
  }));
  // The content sits at the bottom center of a box whose size never animates, and the box follows
  // the frame's own spring. Placed against the frame itself, a face that appears in the middle of
  // a morph would start from wherever layout last saw the frame.
  const stageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: (frameWidth.value - maxWidth) / 2 },
      { translateY: frameHeight.value - windowHeight },
    ],
  }));
  const backing = useDerivedValue(() => withTiming(open ? 0.7 : 0.4, FADE_TIMING), [open]);
  const backingStyle = useAnimatedStyle(() => ({ opacity: backing.value }));
  const presence = useDerivedValue(() => withTiming(visible ? 1 : 0, FADE_TIMING), [visible]);
  const contentStyle = useAnimatedStyle(() => ({ opacity: presence.value }));
  const separation = useDerivedValue(
    () => withSpring(showScrollToEnd ? 1 : 0, SPRING),
    [showScrollToEnd],
  );
  const lift = props.lift;
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  const capsuleShift = useAnimatedStyle(() => ({
    transform: [{ translateX: ARROW_SHIFT * (1 - separation.value) }],
  }));
  const arrowShift = useAnimatedStyle(() => ({
    transform: [
      { translateX: -ARROW_SHIFT * (1 - separation.value) },
      { scale: 0.6 + 0.4 * separation.value },
    ],
    opacity: Math.min(1, separation.value),
  }));

  const content = (
    <Animated.View style={[frameStyle, contentStyle]} pointerEvents="box-none">
      <Animated.View
        pointerEvents="box-none"
        className="absolute left-0 top-0 items-center justify-end"
        style={[{ width: maxWidth, height: windowHeight }, stageStyle]}
      >
        {/* Glass alone lets text behind the pill read through it, and a card holds text of its own. */}
        <Animated.View
          pointerEvents="none"
          className="absolute inset-0 bg-screen"
          style={backingStyle}
        />
        {open && carded !== null ? (
          <Animated.View
            key={`card:${carded.id}`}
            entering={reducedMotion ? undefined : FACE_ENTERING}
            exiting={reducedMotion ? undefined : FACE_EXITING}
            onLayout={(event: LayoutChangeEvent) => measureCard(event.nativeEvent.layout.height)}
            className="absolute px-2 pt-2"
            style={{ bottom: PILL_HEIGHT, width: cardWidth }}
          >
            <ScrollView
              ref={cardScroll}
              alwaysBounceVertical={false}
              keyboardShouldPersistTaps="handled"
              persistentScrollbar
              // Says that there is more below, which a list cut off between two rows does not.
              onContentSizeChange={() => {
                cardScroll.current?.flashScrollIndicators();
                showField();
              }}
              onLayout={showField}
              style={{ maxHeight: props.cardMaxHeight }}
            >
              {carded.card}
              {behind.length > 0 ? (
                <>
                  {carded.card != null ? <View className="mx-2 my-1 h-px bg-border" /> : null}
                  {behind.map((state) => (
                    <View key={state.id}>
                      <PillRow
                        icon={state.icon}
                        label={state.label}
                        detail={state.detail}
                        onPress={isRequest(state) ? () => props.onFront(state.id) : state.onPress}
                        trailing={state.action ? <PillActionButton action={state.action} /> : null}
                      />
                      {state.kind === "limit" ? state.card : null}
                    </View>
                  ))}
                </>
              ) : null}
            </ScrollView>
            <View className="mx-2 mt-1.5 h-px bg-border" />
          </Animated.View>
        ) : null}
        <View
          className="flex-row items-center"
          style={{ height: PILL_HEIGHT, maxWidth: rowMaxWidth }}
          onLayout={(event) => measureRow(event.nativeEvent.layout.width)}
        >
          {face === null ? null : (
            <Animated.View
              key={face.id}
              className="shrink"
              entering={reducedMotion ? undefined : FACE_ENTERING}
              exiting={reducedMotion ? undefined : FACE_EXITING}
            >
              <Face
                state={face}
                open={open}
                opens={opens}
                asks={asks}
                onToggle={() => {
                  if (carded !== null) setToggle({ id: carded.id, open: !open, asks });
                }}
              />
            </Animated.View>
          )}
          {shownSegments}
        </View>
      </Animated.View>
    </Animated.View>
  );
  const arrow = (
    <ControlPill
      accessibilityLabel="Scroll to end"
      activateOnPressIn
      className={
        NATIVE_LIQUID_GLASS_SUPPORTED
          ? "h-10 w-10 bg-transparent"
          : "h-10 w-10 border border-border bg-glass-fallback shadow-md shadow-black/10"
      }
      disabled={!showScrollToEnd}
      icon={{ ios: "chevron.down", android: "keyboard_arrow_down" }}
      onPress={props.onScrollToEnd}
    />
  );
  const hiddenFrom = (shown: boolean) =>
    ({
      pointerEvents: shown ? "box-none" : "none",
      accessibilityElementsHidden: !shown,
      importantForAccessibility: shown ? "auto" : "no-hide-descendants",
    }) as const;

  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0 z-20 items-center"
      style={[{ bottom: "100%", marginBottom: PILL_BOTTOM }, liftStyle]}
      onLayout={(event) => setOverlayWidth(event.nativeEvent.layout.width)}
    >
      {open && !asks ? (
        // A tap anywhere else closes what a tap opened.
        <Pressable
          accessibilityElementsHidden
          importantForAccessibility="no"
          className="absolute"
          style={{
            bottom: 0,
            left: -windowWidth,
            right: -windowWidth,
            height: windowHeight,
          }}
          // As the finger lifts: a view that leaves in the middle of a touch takes the next one, on
          // anything else, with it.
          onPressOut={() => carded && setToggle({ id: carded.id, open: false, asks: false })}
        />
      ) : null}
      {NATIVE_LIQUID_GLASS_SUPPORTED ? (
        <UniwindGlassContainer
          spacing={12}
          pointerEvents="box-none"
          className="flex-row items-end"
          style={{ gap: ARROW_GAP }}
        >
          {/* Glass under a fading parent renders flat, so the material fades itself. */}
          <AnimatedGlassView
            colorScheme={props.colorScheme}
            glassEffectStyle={{ style: visible ? "regular" : "none", animate: true }}
            isInteractive={visible && !open}
            {...hiddenFrom(visible)}
            className="overflow-hidden"
            style={[{ borderRadius: PILL_HEIGHT / 2 }, capsuleShift]}
          >
            {content}
          </AnimatedGlassView>
          <AnimatedGlassView
            colorScheme={props.colorScheme}
            glassEffectStyle={{ style: showScrollToEnd ? "regular" : "none", animate: true }}
            isInteractive
            {...hiddenFrom(showScrollToEnd)}
            className="overflow-hidden rounded-full"
            style={arrowShift}
          >
            {arrow}
          </AnimatedGlassView>
        </UniwindGlassContainer>
      ) : (
        <View pointerEvents="box-none" className="flex-row items-end" style={{ gap: ARROW_GAP }}>
          <Animated.View
            {...hiddenFrom(visible)}
            className="overflow-hidden border border-border bg-glass-fallback shadow-md shadow-black/10"
            style={[{ borderRadius: PILL_HEIGHT / 2 }, capsuleShift, contentStyle]}
          >
            {content}
          </Animated.View>
          <Animated.View {...hiddenFrom(showScrollToEnd)} style={arrowShift}>
            {arrow}
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );
}
