import { Toast } from "@base-ui/react/toast";
import type { ProjectAvatar } from "@t3tools/contracts";

import { BotAvatar } from "./BotAvatar";

/** A bot wrote or needs you while you were elsewhere: its face, what it said, and a click to go there. */
export function BotMessageToast(props: {
  readonly name: string;
  readonly avatar: ProjectAvatar | null;
  readonly needsYou: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl py-2.5 ps-2.5 pe-4 text-start outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={props.onOpen}
    >
      <BotAvatar
        avatar={props.avatar}
        name={props.name}
        status={props.needsYou ? "needs-you" : "idle"}
        size={44}
      />
      <span className="min-w-0 flex-1">
        <Toast.Title
          render={<span className="block truncate font-semibold text-sm" />}
          data-slot="toast-title"
        />
        <Toast.Description
          render={<span className="line-clamp-2 text-muted-foreground text-sm" />}
          data-slot="toast-description"
        />
      </span>
    </button>
  );
}
