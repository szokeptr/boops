import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const LinkPreviewInput = Schema.Struct({
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(2048)),
});
export type LinkPreviewInput = typeof LinkPreviewInput.Type;

export const LinkPreviewImage = Schema.Struct({
  /** A photo fills its square; an icon sits inside one. */
  kind: Schema.Literals(["photo", "icon"]),
  /** Small enough to travel and be saved with the text, so the card arrives whole. */
  dataUrl: Schema.String.check(Schema.isMaxLength(64 * 1024)),
});
export type LinkPreviewImage = typeof LinkPreviewImage.Type;

export const LinkPreview = Schema.Struct({
  /** Null when the page did not say, such as one behind a sign-in. */
  title: Schema.NullOr(Schema.String),
  /** Who posted it, on sites where that matters more than the site. */
  byline: Schema.NullOr(Schema.String),
  image: Schema.NullOr(LinkPreviewImage),
  /** False when asking again later may say more. */
  complete: Schema.Boolean,
});
export type LinkPreview = typeof LinkPreview.Type;
