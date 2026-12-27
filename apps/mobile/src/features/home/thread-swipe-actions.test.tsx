import {
  act,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const pins = await vi.hoisted(async () =>
  (await import("../../testing/workletPins")).createWorkletPins(),
);

vi.mock("react-native", () => ({
  Pressable: (props: { readonly children?: ReactNode }) => props.children,
  View: (props: { readonly children?: ReactNode }) => props.children,
}));
vi.mock("expo-haptics", () => ({}));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/AppText", () => ({ AppText: () => null }));
vi.mock("../../components/ui/Menu", () => ({ Menu: () => null }));
vi.mock("react-native-reanimated", () => ({
  default: { View: (props: { readonly children?: ReactNode }) => props.children },
  cancelAnimation: () => {},
  Easing: { out: () => {}, cubic: () => {} },
  Extrapolation: {},
  ReduceMotion: {},
  interpolate: () => 0,
  runOnJS: () => () => {},
  runOnUI: () => () => {},
  useAnimatedReaction: () => {},
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: unknown) => useState(() => ({ value, set: () => {} }))[0],
  withTiming: () => 0,
}));
// As the library writes it: `close` runs a worklet that reports through a stable callback, and the
// callback reads the row's latest handler from a ref in a scope of its own.
vi.mock("react-native-gesture-handler/ReanimatedSwipeable", () => {
  const useEventCallback = (callback: () => void) => {
    const latest = useRef(callback);
    useLayoutEffect(() => {
      latest.current = callback;
    });
    return useState(() => () => latest.current())[0];
  };
  return {
    default: (props: {
      readonly ref: Ref<unknown>;
      readonly children: ReactNode;
      readonly onSwipeableWillOpen: () => void;
      readonly renderRightActions: (...args: unknown[]) => ReactNode;
    }) => {
      const report = useEventCallback(props.onSwipeableWillOpen);
      const [methods] = useState(() => ({
        close: Object.assign(() => {}, { __closure: [report] }),
      }));
      useImperativeHandle(props.ref, () => methods, [methods]);
      useEffect(() => pins.register(methods.close), [methods]);
      return (
        <>
          {props.renderRightActions({}, {}, methods)}
          {props.children}
        </>
      );
    },
  };
});

import { ThreadSwipeable } from "./thread-swipe-actions";

function setup() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  pins.reset();
}

it("frees a row that leaves the list", async () => {
  setup();
  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      <ThreadSwipeable
        backgroundColor="white"
        fullSwipeWidth={300}
        onDelete={() => {}}
        primaryAction={{
          accessibilityLabel: "Done",
          icon: "checkmark",
          label: "Done",
          onPress: () => {},
        }}
        threadKey="env-1:thread-1"
        threadTitle="Row"
      >
        {() => null}
      </ThreadSwipeable>,
    ),
  );
  expect(pins.count()).toBe(1);

  act(() => root.unmount());

  expect(await pins.survivors()).toBe(0);
});
