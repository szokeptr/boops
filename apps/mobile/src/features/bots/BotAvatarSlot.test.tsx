import { act, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const pins = await vi.hoisted(async () =>
  (await import("../../testing/workletPins")).createWorkletPins(),
);

vi.mock("react-native", () => ({
  PixelRatio: { get: () => 3 },
  View: (props: { readonly children?: ReactNode }) => props.children,
}));
vi.mock("react-native-svg", () => ({ default: () => null }));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("react-native-worklets", () => ({ scheduleOnRN: () => {} }));
vi.mock("react-native-reanimated", () => ({
  default: { View: (props: { readonly children?: ReactNode }) => props.children },
  useAnimatedStyle: (style: unknown) => {
    useEffect(() => pins.register(style), [style]);
    return {};
  },
  useSharedValue: (initial: unknown) => useState(() => ({ get: () => initial, set: () => {} }))[0],
  // As the library writes it: the handle it returns shares a scope with the worklet.
  useFrameCallback: (callback: unknown, autostart: boolean) => {
    const handle = useRef({
      isActive: autostart,
      setActive: (active: boolean) => {
        handle.current.isActive = active;
      },
    });
    useEffect(() => pins.register(callback), [callback, autostart]);
    return handle.current;
  },
}));
vi.mock("../../lib/appState", () => ({
  useAppActive: () => true,
  useReduceMotionEnabled: () => false,
}));
vi.mock("../../lib/assetImageSource", () => ({ assetImageSource: () => null }));
vi.mock("../../state/assets", () => ({
  useAssetUrl: () => null,
  useRefreshAssetUrl: () => async () => null,
}));
vi.mock("../../state/furAvatars", () => ({
  useFurBake: () => null,
  useFurPoster: () => ({ small: "file:///small", large: "file:///large" }),
}));

import { BotAvatarSlot } from "./BotAvatarSlot";

function setup() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  pins.reset();
}

it("frees every avatar of a list that closes", async () => {
  setup();
  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      ["Jarvis", "Hearth", "Picasso"].map((name) => (
        <BotAvatarSlot key={name} avatar={null} name={name} status="idle" size={46} />
      )),
    ),
  );
  expect(pins.count()).toBe(9);

  act(() => root.unmount());

  expect(await pins.survivors()).toBe(0);
});
