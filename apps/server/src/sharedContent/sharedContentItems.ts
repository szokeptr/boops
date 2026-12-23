import {
  isFromAnotherBot,
  type OrchestrationV2ConversationMessage,
  type SharedContentBody,
  type SharedContentSender,
} from "@t3tools/contracts";
import { splitFilePathPosition } from "@t3tools/shared/fileLinks";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import { imageMimeType, isSvgAttachment } from "@t3tools/shared/image";
import { resolveMarkdownFileLinkTarget } from "@t3tools/shared/markdownLinks";
import { type MarkdownReference, markdownReferences } from "@t3tools/shared/markdownReferences";
import { mediaMimeType } from "@t3tools/shared/mediaPreview";
import { fileBasename, isNetworkPath } from "@t3tools/shared/path";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import { videoMimeType } from "@t3tools/shared/video";

export interface SharedThing {
  readonly dedupeKey: string;
  readonly body: SharedContentBody;
}

export interface SharedContentOfMessage {
  readonly sender: SharedContentSender;
  readonly role: "user" | "assistant";
  readonly things: ReadonlyArray<SharedThing>;
}

type SharingMessage = Pick<
  OrchestrationV2ConversationMessage,
  "role" | "text" | "attachments" | "createdBy" | "senderThreadId" | "context" | "routine"
>;

export interface SharingThread {
  readonly id: string;
  /** A helper works for the bot, so its report cites sources to the bot, not to the user. */
  readonly helper: boolean;
  /** Where relative paths in its messages point. */
  readonly cwd: string | undefined;
  /** Whether the message answers another bot, which the user does not see as part of their chat. */
  readonly answersAnotherBot: boolean;
  /** Whether another thread of the same bot sent the message here. */
  readonly sentByOwnThread: boolean;
}

const NOTHING: ReadonlyArray<SharedThing> = [];
const MAX_URL_LENGTH = 4_096;
/** Providers write a failed request as a message; the links in it are the error page's own. */
const PROVIDER_ERROR = /^API Error: \d{3}\b/;

interface Sharer {
  readonly sender: SharedContentSender;
  readonly role: "user" | "assistant";
  /** Whether its words are for the user too, or only the files it carries. */
  readonly speaks: boolean;
}

/** Who shares through the message; null for what agents and the server only tell each other. */
function sharerOf(message: SharingMessage, thread: SharingThread): Sharer | null {
  const bot = { type: "bot" } as const;
  if (message.role === "assistant") {
    return thread.answersAnotherBot ? null : { sender: bot, role: "assistant", speaks: true };
  }
  if (message.role !== "user" || message.routine !== undefined) return null;
  const { chat, guest } = message.context ?? {};
  const outsider = chat?.senderName ?? guest?.name;
  if (outsider !== undefined) {
    return { sender: { type: "other", name: outsider }, role: "user", speaks: true };
  }
  if (message.createdBy === "user") return { sender: { type: "user" }, role: "user", speaks: true };
  if (message.createdBy !== "agent" || isFromAnotherBot(message)) return null;
  if (message.senderThreadId === thread.id) return { sender: bot, role: "assistant", speaks: true };
  // A helper or routine handing files to the conversation. Its note is for the bot, which tells
  // the user what matters; what a helper itself is sent is its assignment.
  return thread.sentByOwnThread && !thread.helper
    ? { sender: bot, role: "user", speaks: false }
    : null;
}

function media(
  mimeType: string,
  fields: Omit<Extract<SharedContentBody, { kind: "media" }>, "kind" | "mediaType" | "mimeType">,
): SharedContentBody {
  return {
    kind: "media",
    mediaType: mimeType.startsWith("video/") ? "video" : "image",
    mimeType,
    ...fields,
  };
}

function attachmentThing(attachment: SharingMessage["attachments"][number]): SharedThing {
  const { id, name, mimeType } = attachment;
  const source = { type: "attachment", attachmentId: id } as const;
  const mediaType =
    attachment.type === "image"
      ? mimeType
      : (imageMimeType(attachment) ??
        (isSvgAttachment(attachment) ? "image/svg+xml" : videoMimeType(attachment)));
  return {
    dedupeKey: `attachment:${id}`,
    body:
      mediaType === null
        ? { kind: "file", name, mimeType, source }
        : media(mediaType, { name, caption: null, source }),
  };
}

const isWebUrl = (value: string) => /^https?:\/\//i.test(value) && URL.canParse(value);

function webThing(reference: MarkdownReference): SharedThing | null {
  const url = new URL(reference.destination);
  if (url.href.length > MAX_URL_LENGTH) return null;
  const mimeType = mediaMimeType(url.href);
  if (reference.type === "image") {
    return {
      dedupeKey: `url:${url.href}`,
      body: media(mimeType === null || mimeType.startsWith("audio/") ? "image/*" : mimeType, {
        name: fileBasename(url.pathname) || url.hostname,
        caption: reference.label || null,
        source: { type: "url", url: url.href },
      }),
    };
  }
  // A page on the bot's own machine opens nowhere else, and a conversation is not a web page.
  if (isLocalLoopbackHost(url.hostname) || parseThreadLinkHref(url.href) !== null) return null;
  const withoutScheme = (value: string) => value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  const address = withoutScheme(url.href);
  return {
    dedupeKey: `link:${address}`,
    body: {
      kind: "link",
      url: url.href,
      title:
        reference.label === "" ||
        withoutScheme(reference.label) === withoutScheme(reference.destination) ||
        withoutScheme(reference.label) === address
          ? null
          : reference.label,
    },
  };
}

function fileThing(reference: MarkdownReference, cwd: string | undefined): SharedThing | null {
  const target = resolveMarkdownFileLinkTarget(reference.destination, cwd);
  if (target === null) return null;
  const { path, line } = splitFilePathPosition(target);
  // `Foo.ts:12` points at code rather than handing over a file.
  if (line !== undefined || isNetworkPath(path)) return null;
  const name = fileBasename(path);
  if (name === "") return null;
  const mimeType = mediaMimeType(path);
  const source = { type: "path", path } as const;
  const caption = reference.label === name || reference.label === path ? "" : reference.label;
  return {
    dedupeKey: `path:${path}`,
    body:
      mimeType === null || mimeType.startsWith("audio/")
        ? { kind: "file", name, mimeType: mimeType ?? "", source }
        : media(mimeType, { name, caption: caption || null, source }),
  };
}

/** The photos, videos, files and links a message puts in front of the user. */
export function sharedContentOf(
  message: SharingMessage,
  thread: SharingThread,
): SharedContentOfMessage | null {
  const sharer = sharerOf(message, thread);
  if (sharer === null) return null;
  const text = message.context?.guest?.text ?? message.text;
  const references =
    sharer.speaks && /\]\(|\]:|:\/\/|www\./.test(text) && !PROVIDER_ERROR.test(text)
      ? markdownReferences(text, message.role === "assistant" ? "assistant" : "user")
      : [];
  const seen = new Set<string>();
  const things = [
    ...message.attachments.map(attachmentThing),
    ...references.flatMap((reference): ReadonlyArray<SharedThing> => {
      const thing = isWebUrl(reference.destination)
        ? thread.helper && reference.type === "link"
          ? null
          : webThing(reference)
        : fileThing(reference, thread.cwd);
      return thing === null ? NOTHING : [thing];
    }),
  ].filter(({ dedupeKey }) => {
    if (seen.has(dedupeKey)) return false;
    seen.add(dedupeKey);
    return true;
  });
  return { sender: sharer.sender, role: sharer.role, things };
}
