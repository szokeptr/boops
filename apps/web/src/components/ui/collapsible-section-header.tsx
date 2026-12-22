import type { ComponentProps, ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../../lib/utils";

const tones = {
  muted: { label: "text-sidebar-muted-foreground", line: "bg-sidebar-border/50" },
  emphasized: { label: "text-sidebar-foreground/80", line: "bg-sidebar-foreground/25" },
  accent: { label: "text-primary", line: "bg-primary/50" },
} as const;

export function CollapsibleSectionHeader({
  children,
  expanded,
  tone = "muted",
  variant = "plain",
  accessory,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded: boolean;
  tone?: keyof typeof tones;
  /** plain: a quiet label with no rule, whose chevron waits for the pointer. */
  variant?: "panel" | "plain";
  accessory?: ReactNode;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "group/section-header flex w-full cursor-pointer items-center gap-2 rounded-md text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        variant === "panel"
          ? "h-8 ps-2 pe-2.5 font-medium"
          : "h-7 px-2 font-semibold hover:text-sidebar-foreground",
        tones[tone].label,
      )}
    >
      <span className="shrink-0">{children}</span>
      <span
        aria-hidden
        // A header with a trailing count drops its rule so it doesn't read as a leader.
        className={cn(
          "h-px min-w-2 flex-1",
          tones[tone].line,
          (accessory || variant === "plain") && "invisible",
        )}
      />
      {accessory}
      <ChevronDownIcon
        aria-hidden
        className={cn(
          "size-3 shrink-0 transition-[rotate,opacity]",
          !expanded && "-rotate-90",
          variant === "plain" &&
            expanded &&
            "opacity-0 group-hover/section-header:opacity-100 group-focus-visible/section-header:opacity-100",
        )}
      />
    </button>
  );
}

/** A plain section header that does not collapse, set in the same type as one that does. */
export function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <h2 className="flex h-7 w-full items-center px-2 text-xs font-semibold text-sidebar-muted-foreground">
      {children}
    </h2>
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-3xs leading-none text-destructive-foreground">{children}</span>
  );
}
