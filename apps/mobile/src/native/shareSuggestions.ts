import { requireOptionalNativeModule } from "expo";

export interface ShareSuggestion {
  readonly id: string;
  readonly name: string;
  readonly avatar: string;
  readonly sentAt: number;
}

interface T3ShareSuggestionsModule {
  donate(suggestion: ShareSuggestion): Promise<void>;
  remove(id: string): Promise<void>;
  removeAll(): Promise<void>;
  fillBackground(picture: string, color: string): Promise<void>;
  sharedRecipient(): string | null;
  clearSharedRecipient(): void;
}

// iOS only; Android's share targets come from its launcher shortcuts.
const native = requireOptionalNativeModule<T3ShareSuggestionsModule>("T3ShareSuggestions");

/** The bots iOS suggests in the share sheet's top row; null where there is no such row. */
export const shareSuggestions: Pick<
  T3ShareSuggestionsModule,
  "donate" | "remove" | "removeAll"
> | null = native;

/** Puts a transparent PNG on a plain background, in place. */
export async function fillPictureBackground(uri: string, color: string): Promise<void> {
  await native?.fillBackground(uri, color);
}

/** The bot picked in the share sheet for the items expo-sharing holds, as JSON. */
export function sharedRecipient(): string | null {
  return native?.sharedRecipient() ?? null;
}

export function clearSharedRecipient(): void {
  native?.clearSharedRecipient();
}
