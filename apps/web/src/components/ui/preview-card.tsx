import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";

import { cn } from "~/lib/utils";

const PreviewCard = PreviewCardPrimitive.Root;

function PreviewCardTrigger(props: PreviewCardPrimitive.Trigger.Props) {
  return <PreviewCardPrimitive.Trigger data-slot="preview-card-trigger" {...props} />;
}

function PreviewCardPopup({
  className,
  align = "start",
  side = "top",
  sideOffset = 6,
  alignOffset,
  anchor,
  size = "default",
  ...props
}: PreviewCardPrimitive.Popup.Props & {
  alignOffset?: PreviewCardPrimitive.Positioner.Props["alignOffset"];
  /** Stands beside this instead of a trigger; moving it glides the card over. */
  anchor?: PreviewCardPrimitive.Positioner.Props["anchor"];
  /** lg: a card to act in, whose rows are rounded inside it. */
  size?: "default" | "lg";
  align?: PreviewCardPrimitive.Positioner.Props["align"];
  side?: PreviewCardPrimitive.Positioner.Props["side"];
  sideOffset?: PreviewCardPrimitive.Positioner.Props["sideOffset"];
}) {
  return (
    <PreviewCardPrimitive.Portal>
      <PreviewCardPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        className={cn(
          "z-[140] max-w-(--available-width)",
          anchor !== undefined &&
            "transition-transform duration-200 ease-drawer data-instant:transition-none motion-reduce:transition-none",
        )}
        data-slot="preview-card-positioner"
        side={side}
        sideOffset={sideOffset}
      >
        <PreviewCardPrimitive.Popup
          className={cn(
            "origin-(--transform-origin) border bg-popover text-popover-foreground shadow-lg outline-none transition-[scale,opacity] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0",
            size === "lg"
              ? // Over a black page a shadow says little, so the card itself is a step lighter.
                "rounded-2xl shadow-xl dark:bg-[color-mix(in_srgb,var(--popover),var(--foreground)_9%)]"
              : "rounded-lg",
            className,
          )}
          data-slot="preview-card-popup"
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  );
}

export { PreviewCard, PreviewCardPopup, PreviewCardTrigger };
