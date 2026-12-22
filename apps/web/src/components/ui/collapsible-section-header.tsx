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
  variant = "default",
  accessory,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded: boolean;
  tone?: keyof typeof tones;
  /** plain: a quiet label with no rule, whose chevron waits for the pointer. */
  variant?: "default" | "panel" | "plain";
  accessory?: ReactNode;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "group/section-header flex h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        variant === "panel" ? "ps-2 pe-2.5" : "px-2",
        variant === "plain" && "h-7 font-semibold hover:text-sidebar-foreground",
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

/** A section header that does not collapse, set in the same type and rule as one that does. */
export function SectionHeader({
  children,
  tone = "muted",
  variant = "default",
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  variant?: "default" | "plain";
}) {
  return (
    <div
      className={cn(
        "flex h-8 w-full items-center gap-2 px-2 text-xs font-medium",
        variant === "plain" && "h-7 font-semibold",
        tones[tone].label,
      )}
    >
      <h2 className="shrink-0">{children}</h2>
      {variant === "plain" ? null : (
        <span aria-hidden className={cn("h-px min-w-2 flex-1", tones[tone].line)} />
      )}
    </div>
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-3xs leading-none text-destructive-foreground">{children}</span>
  );
}
