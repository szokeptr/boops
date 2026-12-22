import { create } from "zustand";

/** Whose artifacts the Artifacts page shows, where the choice sits in the navigation. */
export const useArtifactFilterStore = create<{
  readonly botKey: string | null;
  readonly setBotKey: (botKey: string | null) => void;
}>()((set) => ({ botKey: null, setBotKey: (botKey) => set({ botKey }) }));
