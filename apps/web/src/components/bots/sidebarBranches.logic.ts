/**
 * Which bots stand open in the sidebar. The open bot does, and so does any the user unfolded. While
 * the pointer is in the list nothing may move under it: a bot opened by a click waits until the
 * pointer rests or leaves, and branches already open stay until it leaves.
 */
export interface SidebarBranches {
  /** Unfolded by hand; they stay that way. */
  readonly unfolded: ReadonlySet<string>;
  /** The open bot folded by hand; that lasts while it is open. */
  readonly folded: string | null;
  /** Clicked with the pointer still on the move, perhaps to the next one. */
  readonly pending: ReadonlySet<string>;
  /** Open since the pointer came in; null while it is elsewhere. */
  readonly lingering: ReadonlySet<string> | null;
}

export const NO_BRANCHES: SidebarBranches = {
  unfolded: new Set(),
  folded: null,
  pending: new Set(),
  lingering: null,
};

export function isBranchOpen(state: SidebarBranches, openBot: string | null, key: string): boolean {
  if (key === state.folded) return false;
  return (
    state.unfolded.has(key) ||
    state.lingering?.has(key) === true ||
    (key === openBot && !state.pending.has(key))
  );
}

/** Settles the state on the bot that is open now; the same object when nothing changes. */
export function followOpenBot(state: SidebarBranches, openBot: string | null): SidebarBranches {
  let next = state;
  if (next.folded !== null && next.folded !== openBot) next = { ...next, folded: null };
  if (
    next.lingering !== null &&
    openBot !== null &&
    !next.pending.has(openBot) &&
    !next.lingering.has(openBot)
  ) {
    next = { ...next, lingering: new Set(next.lingering).add(openBot) };
  }
  return next;
}

export const pointerEntered = (state: SidebarBranches): SidebarBranches =>
  state.lingering === null ? { ...state, lingering: new Set() } : state;

export const pointerLeft = (state: SidebarBranches): SidebarBranches => ({
  ...state,
  pending: new Set(),
  lingering: null,
});

/** A click that opens a bot; only a pointer in the list has rows to keep still for. */
export const botClicked = (
  state: SidebarBranches,
  openBot: string | null,
  key: string,
): SidebarBranches =>
  state.lingering === null || isBranchOpen(state, openBot, key)
    ? state
    : { ...state, pending: new Set(state.pending).add(key) };

const without = (keys: ReadonlySet<string>, key: string): ReadonlySet<string> =>
  new Set([...keys].filter((other) => other !== key));

export const pointerRested = (state: SidebarBranches, key: string): SidebarBranches =>
  state.pending.has(key) ? { ...state, pending: without(state.pending, key) } : state;

export function branchToggled(
  state: SidebarBranches,
  openBot: string | null,
  key: string,
  open: boolean,
): SidebarBranches {
  return {
    unfolded: open ? new Set(state.unfolded).add(key) : without(state.unfolded, key),
    lingering: open || state.lingering === null ? state.lingering : without(state.lingering, key),
    pending: without(state.pending, key),
    folded: open ? null : key === openBot ? key : state.folded,
  };
}
