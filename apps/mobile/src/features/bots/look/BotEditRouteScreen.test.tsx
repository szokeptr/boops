import type { ProjectAvatar } from "@t3tools/contracts";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const { Children, screen } = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => <>{children}</>,
  screen: {
    // The native header reads its item factories once, not on every render.
    rightItems: undefined as (() => ReadonlyArray<{ onPress: () => void }>) | undefined,
    pick: undefined as ((avatar: ProjectAvatar) => void) | undefined,
    update: vi.fn(async (_input: unknown) => ({ _tag: "Success" })),
    goBack: vi.fn(),
  },
}));
const AVATAR: ProjectAvatar = {
  hue: "sky",
  accessory: "none",
  glow: "mint",
  shape: "round",
  fur: { shape: "round", face: "classic", extra: "none", coat: "#3062ff", accent: "#ffcf33" },
};

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  View: Children,
  useWindowDimensions: () => ({ height: 800 }),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: screen.goBack }),
  usePreventRemove: () => {},
}));
vi.mock("../../../components/ui/AppBar", () => ({
  AppBar: (props: { options: { unstable_headerRightItems: typeof screen.rightItems } }) => {
    screen.rightItems ??= props.options.unstable_headerRightItems;
    return null;
  },
}));
vi.mock("../../../components/ui/AppText", () => ({ AppTextInput: () => null }));
vi.mock("../../../components/ui/Dialog", () => ({ alert: vi.fn(), confirm: vi.fn() }));
vi.mock("../../../components/ui/EmptyState", () => ({ EmptyState: () => null }));
vi.mock("../../../components/ui/ScreenContent", () => ({ ScreenContent: Children }));
vi.mock("../../../components/ui/ScreenScrollView", () => ({ ScreenScrollView: Children }));
vi.mock("../../../state/entities", () => ({
  useProject: () => ({ environmentId: "env", id: "pip", title: "Pip", avatar: AVATAR }),
}));
vi.mock("../../../state/furAvatars", () => ({ rememberFurStill: vi.fn() }));
vi.mock("../../../state/projects", () => ({ projectEnvironment: {} }));
vi.mock("../../../state/use-atom-command", () => ({ useAtomCommand: () => screen.update }));
vi.mock("./BotLookEditor", () => ({
  BotLookOptions: () => null,
  BotLookStage: () => null,
  BotLookTabs: () => null,
  useBotLookEditor: (_avatar: unknown, _name: string, onChange: typeof screen.pick) => {
    screen.pick = onChange;
    return { poster: null };
  },
}));

import { BotEditRouteScreen } from "./BotEditRouteScreen";

it("saves the last look picked, not the one the header was drawn with", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  try {
    const params = { environmentId: "env", projectId: "pip" };
    act(() => root.render(<BotEditRouteScreen route={{ key: "k", name: "n", params } as never} />));
    const wearing = (fur: object) => ({ ...AVATAR, fur: { ...AVATAR.fur!, ...fur } });
    act(() => screen.pick!(wearing({ shape: "pear" })));
    act(() => screen.pick!(wearing({ shape: "pear", extra: "wings" })));
    await act(async () => screen.rightItems!()[0]!.onPress());

    expect(screen.update).toHaveBeenCalledExactlyOnceWith({
      environmentId: "env",
      input: { projectId: "pip", avatar: wearing({ shape: "pear", extra: "wings" }) },
    });
    expect(screen.goBack).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
