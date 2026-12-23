import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  MessageId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const SharedContentKind = Schema.Literals(["media", "file", "link"]);
export type SharedContentKind = typeof SharedContentKind.Type;

/** Where a shared photo, video or file lives. */
export const SharedContentSource = Schema.Union([
  Schema.Struct({ type: Schema.Literal("attachment"), attachmentId: TrimmedNonEmptyString }),
  /** An absolute path on the bot's machine, which the bot can still change or delete. */
  Schema.Struct({ type: Schema.Literal("path"), path: TrimmedNonEmptyString }),
  Schema.Struct({ type: Schema.Literal("url"), url: TrimmedNonEmptyString }),
]);
export type SharedContentSource = typeof SharedContentSource.Type;

export const SharedContentSender = Schema.Union([
  Schema.Struct({ type: Schema.Literal("user") }),
  Schema.Struct({ type: Schema.Literal("bot") }),
  /** A guest, or someone in an outside chat such as Telegram. */
  Schema.Struct({ type: Schema.Literal("other"), name: Schema.String }),
]);
export type SharedContentSender = typeof SharedContentSender.Type;

/** What a message shared, without where and when. */
export const SharedContentBody = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("media"),
    mediaType: Schema.Literals(["image", "video"]),
    name: Schema.String,
    mimeType: Schema.String,
    /** The words the sender put on it, when they say more than its file name. */
    caption: Schema.NullOr(Schema.String),
    source: SharedContentSource,
  }),
  Schema.Struct({
    kind: Schema.Literal("file"),
    name: Schema.String,
    mimeType: Schema.String,
    source: SharedContentSource,
  }),
  Schema.Struct({
    kind: Schema.Literal("link"),
    url: TrimmedNonEmptyString,
    /** The link's text, when it was not just the address. */
    title: Schema.NullOr(Schema.String),
  }),
]);
export type SharedContentBody = typeof SharedContentBody.Type;

/** One thing shared with a bot or by it, at the last message that mentioned it. */
export const SharedContentItem = Schema.Struct({
  /** The same for every mention of one link or file. */
  id: TrimmedNonEmptyString,
  threadId: ThreadId,
  messageId: MessageId,
  sharedAt: IsoDateTime,
  sender: SharedContentSender,
  /** Whose side of the conversation shows the message, for finding it there. */
  role: Schema.Literals(["user", "assistant"]),
  /** Null for links, and for media served from another site. */
  sizeBytes: Schema.NullOr(NonNegativeInt),
  /** Null unless a video's file says how long it is. */
  durationMs: Schema.NullOr(NonNegativeInt),
  body: SharedContentBody,
});
export type SharedContentItem = typeof SharedContentItem.Type;

const MAX_PAGE_SIZE = 200;

export const SharedContentListInput = Schema.Struct({
  projectId: ProjectId,
  kind: SharedContentKind,
  /** `nextCursor` of the page before; absent for the newest. */
  cursor: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(1_024))),
  limit: PositiveInt.check(Schema.isLessThanOrEqualTo(MAX_PAGE_SIZE)),
});
export type SharedContentListInput = typeof SharedContentListInput.Type;

/** Newest first. */
export const SharedContentPage = Schema.Struct({
  items: Schema.Array(SharedContentItem),
  nextCursor: Schema.NullOr(TrimmedNonEmptyString),
});
export type SharedContentPage = typeof SharedContentPage.Type;

export const SharedContentSummary = Schema.Struct({
  counts: Schema.Struct({ media: NonNegativeInt, file: NonNegativeInt, link: NonNegativeInt }),
  /** When something was last shared, so a list knows to look again. */
  lastSharedAt: Schema.NullOr(IsoDateTime),
  /** The newest few photos and videos, for a preview strip. */
  recentMedia: Schema.Array(SharedContentItem),
});
export type SharedContentSummary = typeof SharedContentSummary.Type;

export const SharedContentSummaryInput = Schema.Struct({ projectId: ProjectId });
export type SharedContentSummaryInput = typeof SharedContentSummaryInput.Type;

export class SharedContentError extends Schema.TaggedError<SharedContentError>()(
  "SharedContentError",
  {
    operation: Schema.Literals(["index", "list", "summarize"]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return "Could not read what was shared with this bot.";
  }
}
