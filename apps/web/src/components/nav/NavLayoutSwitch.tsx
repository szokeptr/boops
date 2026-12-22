import { XIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { registerCommands } from "../../shortcuts/dispatcher";
import { Button } from "../ui/button";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  cycleNavLayout,
  hideNavSwitch,
  NAV_LAYOUTS,
  NAV_PREVIEW_WINDOW_BUTTONS,
  type NavLayout,
  setNavLayout,
  useNavLayoutStore,
} from "./navLayout";

// Ctrl+Alt+Shift+N, next to the replay picker's R.
const listen = (node: HTMLElement | null) =>
  node === null
    ? undefined
    : registerCommands(
        {},
        {
          onKeyDown: (event) => {
            if (!event.ctrlKey || !event.altKey || !event.shiftKey || event.code !== "KeyN") {
              return false;
            }
            event.preventDefault();
            cycleNavLayout();
            return true;
          },
        },
      );

/** Dev only: flips the whole app between the navigation layouts. */
export function NavLayoutSwitch() {
  const { layout, switchShown } = useNavLayoutStore();
  return (
    <>
      <span ref={listen} hidden />
      {NAV_PREVIEW_WINDOW_BUTTONS ? <DrawnWindowButtons /> : null}
      {switchShown ? (
        <div className="fixed end-3 bottom-3 z-40 flex items-center gap-1 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg">
          <ToggleGroup
            aria-label="Navigation layout"
            value={[layout]}
            onValueChange={(next) => {
              const [value] = next;
              if (value !== undefined) setNavLayout(value as NavLayout);
            }}
          >
            {NAV_LAYOUTS.map(({ id, name, summary }) => (
              <Toggle key={id} value={id} title={summary}>
                {name}
              </Toggle>
            ))}
          </ToggleGroup>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Hide the navigation switch"
            onClick={hideNavSwitch}
          >
            <XIcon />
          </Button>
        </div>
      ) : null}
    </>
  );
}

const WINDOW_BUTTON_COLORS = ["bg-[#ff5f57]", "bg-[#febc2e]", "bg-[#28c840]"];

/** Where the Mac app has its own, at the desktop shell's `trafficLightPosition`. */
function DrawnWindowButtons() {
  return (
    <div aria-hidden className="pointer-events-none fixed top-5 left-4 z-[200] flex gap-2">
      {WINDOW_BUTTON_COLORS.map((color) => (
        <span key={color} className={cn("size-3 rounded-full", color)} />
      ))}
    </div>
  );
}
