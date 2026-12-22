import { create } from "zustand";

import { isElectron } from "../../env";

/** The ways around the app being compared. Dev builds only, until one of them is chosen. */
export type NavLayout = "classic" | "outline" | "rooms" | "shelf";

export const NAV_LAYOUTS: ReadonlyArray<{
  readonly id: NavLayout;
  readonly key: string;
  readonly name: string;
  readonly summary: string;
}> = [
  { id: "classic", key: "now", name: "Current", summary: "The sidebar as it ships today" },
  { id: "outline", key: "a", name: "A · Outline", summary: "One list; the open bot unfolds in it" },
  { id: "rooms", key: "b", name: "B · Rooms", summary: "A rail of faces, and a room for each bot" },
  { id: "shelf", key: "c", name: "C · Shelf", summary: "No sidebar; bots stand on the top edge" },
];

export const NAV_SWITCH_AVAILABLE = import.meta.env.DEV;

const LAYOUT_KEY = "boops:nav-layout";
const SWITCH_KEY = "boops:nav-switch";

function parseLayout(value: string | null): NavLayout | null {
  return NAV_LAYOUTS.find(({ id, key }) => id === value || key === value)?.id ?? null;
}

function readInitial(): { readonly layout: NavLayout; readonly switchShown: boolean } {
  if (!NAV_SWITCH_AVAILABLE) return { layout: "classic", switchShown: false };
  const asked = parseLayout(new URLSearchParams(window.location.search).get("nav"));
  if (asked !== null) {
    localStorage.setItem(LAYOUT_KEY, asked);
    localStorage.setItem(SWITCH_KEY, "shown");
  }
  return {
    layout: asked ?? parseLayout(localStorage.getItem(LAYOUT_KEY)) ?? "classic",
    switchShown: localStorage.getItem(SWITCH_KEY) === "shown",
  };
}

/** `?lights=1` draws the Mac window's buttons in a browser, to judge what stands beside them. */
function readWindowButtons(): boolean {
  if (!NAV_SWITCH_AVAILABLE || isElectron) return false;
  const asked = new URLSearchParams(window.location.search).get("lights");
  if (asked !== null) localStorage.setItem("boops:nav-lights", asked);
  return localStorage.getItem("boops:nav-lights") === "1";
}

export const NAV_PREVIEW_WINDOW_BUTTONS = readWindowButtons();

interface NavLayoutState {
  readonly layout: NavLayout;
  /** The floating switch, which `?nav=` and picking a layout bring up. */
  readonly switchShown: boolean;
}

export const useNavLayoutStore = create<NavLayoutState>()(readInitial);

export const useNavLayout = () => useNavLayoutStore((state) => state.layout);

export function setNavLayout(layout: NavLayout) {
  localStorage.setItem(LAYOUT_KEY, layout);
  localStorage.setItem(SWITCH_KEY, "shown");
  useNavLayoutStore.setState({ layout, switchShown: true });
}

export function hideNavSwitch() {
  localStorage.setItem(SWITCH_KEY, "hidden");
  useNavLayoutStore.setState({ switchShown: false });
}

export function cycleNavLayout() {
  const index = NAV_LAYOUTS.findIndex(({ id }) => id === useNavLayoutStore.getState().layout);
  setNavLayout(NAV_LAYOUTS[(index + 1) % NAV_LAYOUTS.length]!.id);
}
