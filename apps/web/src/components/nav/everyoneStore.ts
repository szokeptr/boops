import { create } from "zustand";

/** The view of every bot at once, which the navigation, a menu and the command palette open. */
export const useEveryoneStore = create<{ readonly open: boolean }>()(() => ({ open: false }));

export const setEveryoneOpen = (open: boolean) => useEveryoneStore.setState({ open });
