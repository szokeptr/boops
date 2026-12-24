import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
import { create } from "zustand";

/** Dictation into one draft, as the pill shows it. The microphone button owns the recording. */
export interface DictationSession extends VoiceInputState {
  readonly startedAt: string | null;
  /** The open microphone, for the waveform. */
  readonly stream: MediaStream | null;
  readonly start: () => void;
  readonly cancel: () => void;
}

const useDictationStore = create<{
  readonly byOwnerKey: Readonly<Record<string, DictationSession>>;
}>(() => ({ byOwnerKey: {} }));

export function useDictationSession(ownerKey: string): DictationSession | null {
  return useDictationStore((state) => state.byOwnerKey[ownerKey] ?? null);
}

export function publishDictation(ownerKey: string, session: DictationSession | null): void {
  useDictationStore.setState((state) => {
    const { [ownerKey]: _previous, ...others } = state.byOwnerKey;
    return { byOwnerKey: session === null ? others : { ...others, [ownerKey]: session } };
  });
}
