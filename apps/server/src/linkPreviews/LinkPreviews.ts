/**
 * The title and small picture shown under a link in a conversation. This server reads the page,
 * so the phone never contacts the site, and the answer is kept, so a site hears from the user's
 * server once and not each time the conversation is opened.
 */
import { LinkPreview, type LinkPreviewImage } from "@t3tools/contracts";
import { webLinkLabel } from "@t3tools/shared/bareLinkLabel";
import { readImageDimensions } from "@t3tools/shared/imageDimensions";
import { previewableUrl } from "@t3tools/shared/linkPreview";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Hex from "effect/encoding/Hex";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Persistable from "effect/persistence/Persistable";
import * as PersistedCache from "effect/persistence/PersistedCache";
import * as Persistence from "effect/persistence/Persistence";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { decodePage, plainLine, readPageMetadata } from "./pageMetadata.ts";
import * as PublicHttp from "./PublicHttp.ts";

const STORE_ID = "link-v1";
const KEEP_FOR = Duration.days(30);
/** A page that said nothing is asked again later: it may have been down, or private then. */
const RETRY_AFTER = Duration.hours(1);
const FETCHES_AT_ONCE = 4;
const PAGE_TIMEOUT = Duration.seconds(6);
const IMAGE_TIMEOUT = Duration.seconds(5);
const RESIZE_TIMEOUT = Duration.seconds(10);
/** Enough for heads that carry large inline scripts; only the head is read. */
const PAGE_MAX_BYTES = 1024 * 1024;
/** 202 is how some sites serve a "prove you are human" page, title and all. */
const TURNED_AWAY = new Set([202, 401, 403, 406]);
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_MAX_PIXELS = 50_000_000;
/** The card's square at three times the density. */
const PHOTO_PIXELS = 192;
const ICON_PIXELS = 96;
/** An image this small is sent as it is where nothing on the machine can shrink one. */
const UNTOUCHED_IMAGE_BYTES = 40 * 1024;

const NOTHING: LinkPreview = { title: null, byline: null, image: null };

export class LinkPreviews extends Context.Service<
  LinkPreviews,
  {
    /** Never fails: a link with nothing to show has a preview with nothing in it. */
    readonly get: (url: string) => Effect.Effect<LinkPreview>;
  }
>()("boops/linkPreviews/LinkPreviews") {}

class Lookup extends Persistable.Class<{ payload: { key: string; url: string } }>()(
  "LinkPreviewLookup",
  { primaryKey: ({ key }) => key, success: LinkPreview },
) {}

/** What a page or a site's own embed endpoint said, before its picture is fetched. */
interface Described {
  readonly title: string | null;
  readonly byline: string | null;
  readonly image: { readonly kind: LinkPreviewImage["kind"]; readonly url: string } | null;
  /** Used when `image` is missing or cannot be read. */
  readonly iconUrl?: string | null;
}

const OEmbed = Schema.Struct({
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  author_name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  thumbnail_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  html: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
const decodeOEmbed = Schema.decodeUnknownEffect(Schema.fromJsonString(OEmbed));

const Media = Schema.Struct({
  url: Schema.optionalKey(Schema.String),
  thumbnail_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
const PostPicture = Schema.Struct({
  tweet: Schema.Struct({
    author: Schema.Struct({ avatar_url: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
    media: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          photos: Schema.optionalKey(Schema.Array(Media)),
          videos: Schema.optionalKey(Schema.Array(Media)),
        }),
      ),
    ),
  }),
});
const decodePostPicture = Schema.decodeUnknownEffect(Schema.fromJsonString(PostPicture));

/** The words of a post, out of the blockquote X embeds: no markup, and no link to its own photo. */
function postText(html: string): string | null {
  const [, body = ""] = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html) ?? [];
  return plainLine(
    body
      .replace(/<a\b[^>]*>(?:pic\.twitter\.com|https:\/\/t\.co)\/[^<]*<\/a>/gi, "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, ""),
  );
}

const postId = (url: URL): string | null =>
  /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/.test(url.hostname)
    ? (/^\/(?:i\/web|i|\w{1,15})\/status\/(\d{1,20})(?:\/|$)/.exec(url.pathname)?.[1] ?? null)
    : null;

/** Where a video site describes its own videos, whose pages are heavy or need a browser. */
function videoEndpoint(url: URL): string | null {
  const host = url.hostname.replace(/^(?:www|m|music)\./, "");
  const isYouTube =
    host === "youtu.be" ||
    (host === "youtube.com" && /^\/(?:watch|shorts\/|live\/)/.test(url.pathname));
  if (isYouTube) return "https://www.youtube.com/oembed?format=json&url=";
  const isTikTok = host === "tiktok.com" && url.pathname.includes("/video/");
  return isTikTok ? "https://www.tiktok.com/oembed?url=" : null;
}

const isRedditPost = (url: URL) =>
  /^(?:www\.|old\.|new\.)?reddit\.com$/.test(url.hostname) && url.pathname.includes("/comments/");

const gitHubOwner = (url: URL): string | null =>
  /^(?:www\.)?github\.com$/.test(url.hostname)
    ? (/^\/([a-z\d](?:[a-z\d-]{0,38}))(?:\/|$)/i.exec(url.pathname)?.[1] ?? null)
    : null;

/** "Fix it by ana · Pull Request #12 · acme/app" says more as "Fix it", from acme/app#12. */
function gitHubText(pageTitle: string, url: URL) {
  const title = pageTitle
    .replace(/^GitHub - /, "")
    .replace(/(?: by \S+)? · (?:Pull Request|Issue|Discussion) #\d+ · \S+$/, "");
  const label = webLinkLabel(url);
  return { title, byline: label.includes("#") ? label : null };
}

/** Where a site sends someone who is not signed in. Its title is about signing in, not the link. */
function endedAtSignIn(asked: URL, landed: URL): boolean {
  const signIn = (url: URL) =>
    /^(?:accounts|login|signin|auth|sso|consent)\./.test(url.hostname) ||
    /\/(?:log-?in|sign-?in|sign_in|sso|authorize|authwall)(?:\/|\.|$)/i.test(url.pathname);
  return signIn(landed) && !signIn(asked);
}

const ascii = new TextDecoder("latin1");
const headEnded = () => {
  let checked = 0;
  return (bytes: Uint8Array) => {
    const ended = /<\/head\b|<body\b/i.test(ascii.decode(bytes.subarray(checked)));
    checked = Math.max(0, bytes.length - 8);
    return ended;
  };
};

const isIco = (bytes: Uint8Array) =>
  bytes.length > 6 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0;

const imageMimeType = (bytes: Uint8Array): string =>
  bytes[0] === 0x89
    ? "image/png"
    : bytes[0] === 0x47
      ? "image/gif"
      : bytes[0] === 0x52
        ? "image/webp"
        : "image/jpeg";

/** Crops a photo of this size to the card's square; with no size, shrinks an icon and keeps all of it. */
function resizeCommand(
  platform: NodeJS.Platform,
  photo: { readonly width: number; readonly height: number } | null,
  from: string,
  to: string,
) {
  const side = String(photo ? Math.min(PHOTO_PIXELS, photo.width, photo.height) : ICON_PIXELS);
  if (platform === "darwin") {
    const shortEdge = photo && photo.width < photo.height ? "--resampleWidth" : "--resampleHeight";
    const args = photo
      ? ["-s", "format", "jpeg", "-s", "formatOptions", "75", shortEdge, side, "-c", side, side]
      : ["-s", "format", "png", "-Z", side];
    return { command: "/usr/bin/sips", args: [...args, from, "--out", to] };
  }
  const fit = photo
    ? `scale=${side}:${side}:force_original_aspect_ratio=increase,crop=${side}:${side}`
    : `scale=${side}:${side}:force_original_aspect_ratio=decrease`;
  const input = ["-v", "error", "-protocol_whitelist", "file", "-i", from];
  return { command: "ffmpeg", args: [...input, "-frames:v", "1", "-vf", fit, "-q:v", "4", to] };
}

const make = Effect.gen(function* () {
  const http = yield* PublicHttp.PublicHttp;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const platform = yield* HostProcess.Platform;
  const digest = yield* Digest.Digest;
  const slots = yield* Semaphore.make(FETCHES_AT_ONCE);

  const readText = Effect.fnUntraced(function* (url: string) {
    const response = yield* http.get({
      url,
      accept: "application/json",
      maxBytes: PAGE_MAX_BYTES,
      timeout: PAGE_TIMEOUT,
    });
    return response.status === 200 ? new TextDecoder().decode(response.bytes) : "";
  });

  const oEmbed = (endpoint: string, url: string) =>
    readText(`${endpoint}${encodeURIComponent(url)}`).pipe(Effect.flatMap(decodeOEmbed));

  /**
   * X answers no page request with a title, so the words come from its own embed endpoint. That has
   * no picture, and X offers it nowhere else: FxTwitter, which mirrors posts for link previews, is
   * asked for that alone and learns only the post's number.
   */
  const describePost = Effect.fnUntraced(function* (id: string) {
    const [post, picture] = yield* Effect.all(
      [
        oEmbed(
          "https://publish.x.com/oembed?omit_script=1&dnt=1&url=",
          `https://x.com/i/status/${id}`,
        ),
        readText(`https://api.fxtwitter.com/status/${id}`).pipe(
          Effect.flatMap(decodePostPicture),
          Effect.map(({ tweet }) => ({
            media: tweet.media?.photos?.[0]?.url ?? tweet.media?.videos?.[0]?.thumbnail_url,
            avatar: tweet.author.avatar_url?.replace("_normal.", "_200x200."),
          })),
          Effect.orElseSucceed(() => null),
        ),
      ],
      { concurrency: "unbounded" },
    );
    const author = plainLine(post.author_name);
    const text = postText(post.html ?? "");
    const url = picture?.media ?? picture?.avatar;
    return {
      title: text ?? (author && `Post by ${author}`),
      byline: text ? author : null,
      image: url ? { kind: "photo", url } : null,
      iconUrl: "https://x.com/favicon.ico",
    } satisfies Described;
  });

  const describeVideo = Effect.fnUntraced(function* (endpoint: string, url: string) {
    const video = yield* oEmbed(endpoint, url);
    return {
      title: plainLine(video.title),
      byline: plainLine(video.author_name),
      image: video.thumbnail_url
        ? // YouTube's larger one is letterboxed, which a square crop would show as black bars.
          { kind: "photo", url: video.thumbnail_url.replace("/hqdefault.", "/mqdefault.") }
        : null,
      iconUrl: new URL("/favicon.ico", endpoint).href,
    } satisfies Described;
  });

  const describeRedditPost = Effect.fnUntraced(function* (url: string) {
    const post = yield* oEmbed("https://www.reddit.com/oembed?url=", url);
    return {
      title: plainLine(post.title),
      byline: null,
      image: null,
      iconUrl: "https://www.reddit.com/favicon.ico",
    } satisfies Described;
  });

  /** Sites whose pages say too little to a server, but that describe their own links elsewhere. */
  const describeKnown = (url: URL) => {
    const id = postId(url);
    if (id !== null) return describePost(id);
    const video = videoEndpoint(url);
    if (video !== null) return describeVideo(video, url.href);
    return isRedditPost(url) ? describeRedditPost(url.href) : null;
  };

  const describePage = Effect.fnUntraced(function* (asked: URL) {
    const owner = gitHubOwner(asked);
    // GitHub's own picture is a banner of text; its owner's face says more in a small square.
    const avatar = owner ? `https://github.com/${owner}.png?size=${PHOTO_PIXELS}` : null;
    const read = (introduction: "first" | "second") =>
      http.get({
        url: asked.href,
        accept: "text/html,application/xhtml+xml;q=0.9,image/*;q=0.8,*/*;q=0.5",
        maxBytes: PAGE_MAX_BYTES,
        timeout: PAGE_TIMEOUT,
        enough: headEnded(),
        introduction,
      });
    const first = yield* read("first");
    const response = TURNED_AWAY.has(first.status) ? yield* read("second") : first;
    // A short link, such as t.co, that ended at one of those sites.
    const known = describeKnown(response.url);
    if (known) return yield* known;
    if (response.contentType.startsWith("image/")) {
      return { ...NOTHING, image: { kind: "photo", url: response.url.href } } satisfies Described;
    }
    const isPage = /^(?:text\/html|application\/xhtml\+xml)/.test(response.contentType);
    const page = readPageMetadata(
      isPage ? decodePage(response.bytes, response.contentType) : "",
      response.url,
    );
    const says = response.status === 200 && !endedAtSignIn(asked, response.url);
    const image = avatar ?? (says ? page.imageUrl : null);
    const named = says && page.title ? page.title : null;
    return {
      ...(owner && named ? gitHubText(named, asked) : { title: named, byline: null }),
      image: image ? { kind: "photo", url: image } : null,
      iconUrl: page.iconUrl,
    } satisfies Described;
  });

  const resize = Effect.fnUntraced(function* (
    bytes: Uint8Array,
    kind: LinkPreviewImage["kind"],
    size: { readonly width: number; readonly height: number } | null,
  ) {
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "boops-link-preview-" });
    const from = path.join(directory, "original");
    const to = path.join(directory, kind === "photo" ? "small.jpg" : "small.png");
    yield* fileSystem.writeFile(from, bytes);
    yield* runner.run({
      ...resizeCommand(platform, kind === "photo" ? size : null, from, to),
      timeout: RESIZE_TIMEOUT,
      outputMode: "truncate",
    });
    return {
      bytes: yield* fileSystem.readFile(to),
      mimeType: kind === "photo" ? "image/jpeg" : "image/png",
    };
  }, Effect.scoped);

  const readImage = Effect.fnUntraced(function* (kind: LinkPreviewImage["kind"], url: string) {
    const { status, bytes } = yield* http.get({
      url,
      accept: "image/png,image/jpeg,image/webp,image/gif;q=0.9,image/*;q=0.5",
      maxBytes: IMAGE_MAX_BYTES,
      timeout: IMAGE_TIMEOUT,
    });
    // Read from the bytes, not the header: the image tools must never be handed anything else.
    const size = readImageDimensions(bytes);
    const readable = size !== null || (kind === "icon" && isIco(bytes));
    if (status !== 200 || !readable) return null;
    if (size && size.width * size.height > IMAGE_MAX_PIXELS) return null;
    // A photo smaller than its square is a tracking pixel or a stray icon.
    if (kind === "photo" && size && Math.min(size.width, size.height) < 48) return null;
    const small = yield* resize(bytes, kind, size).pipe(
      Effect.catch((cause) =>
        Effect.logDebug("Could not shrink a link's picture.", { cause }).pipe(
          Effect.as(
            size && bytes.length <= UNTOUCHED_IMAGE_BYTES
              ? { bytes, mimeType: imageMimeType(bytes) }
              : null,
          ),
        ),
      ),
    );
    return small
      ? { kind, dataUrl: `data:${small.mimeType};base64,${Base64.encode(small.bytes)}` }
      : null;
  });

  const fetchPreview = Effect.fn("LinkPreviews.fetch")(function* (href: string) {
    const url = previewableUrl(href);
    if (!url) return NOTHING;
    yield* Effect.annotateCurrentSpan({ host: url.hostname });
    const quietly = <A, E>(effect: Effect.Effect<A, E>) =>
      effect.pipe(
        Effect.tapError((cause) =>
          Effect.logDebug("Could not read a link's preview.", { host: url.hostname, cause }),
        ),
        Effect.orElseSucceed(() => null),
      );
    const described: Described = (yield* quietly(describeKnown(url) ?? describePage(url))) ?? {
      ...NOTHING,
      image: null,
      iconUrl: new URL("/favicon.ico", url).href,
    };
    const { title, byline, iconUrl } = described;
    const photo = described.image
      ? yield* quietly(readImage(described.image.kind, described.image.url))
      : null;
    const image = photo ?? (iconUrl ? yield* quietly(readImage("icon", iconUrl)) : null);
    return { title, byline, image } satisfies LinkPreview;
  });

  const timeToLive: Persistable.TimeToLiveFn<Lookup> = Exit.match({
    onSuccess: ({ title }) => (title === null ? RETRY_AFTER : KEEP_FOR),
    onFailure: () => Duration.zero,
  });
  const cache = yield* PersistedCache.make(
    ({ url }: Lookup) => slots.withPermit(fetchPreview(url)),
    { storeId: STORE_ID, timeToLive, inMemoryTTL: timeToLive, inMemoryCapacity: 256 },
  ).pipe(Effect.provide(Persistence.layerKvs));

  return LinkPreviews.of({
    get: Effect.fn("LinkPreviews.get")(
      function* (url) {
        const key = yield* digest
          .digest(Digest.sha256, new TextEncoder().encode(url))
          .pipe(Effect.map(Hex.encode));
        return yield* cache.get(new Lookup({ key, url }));
      },
      Effect.catch((cause) =>
        Effect.logWarning("Could not use the link preview cache.", { cause }).pipe(
          Effect.as(NOTHING),
        ),
      ),
    ),
  });
});

/** The store drops an expired entry only when it is read again, and most links never are. */
const pruneExpired = Effect.fn("LinkPreviews.pruneExpired")(function* (directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cutoff = (yield* Clock.currentTimeMillis) - Duration.toMillis(KEEP_FOR);
  const names = yield* fileSystem.readDirectory(directory);
  yield* Effect.forEach(
    names.filter((name) => name.startsWith(STORE_ID)),
    (name) => {
      const file = path.join(directory, name);
      return fileSystem.stat(file).pipe(
        Effect.flatMap(({ mtime }) =>
          Option.exists(mtime, (at) => at.getTime() < cutoff)
            ? fileSystem.remove(file)
            : Effect.void,
        ),
        Effect.ignore,
      );
    },
    { concurrency: 8, discard: true },
  );
});

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const directory = path.join(config.providerStatusCacheDir, "link-previews");
    const store = Layer.effectDiscard(pruneExpired(directory).pipe(Effect.ignore)).pipe(
      Layer.provideMerge(KeyValueStore.layerFileSystem(directory)),
      Layer.catch(() => KeyValueStore.layerMemory),
    );
    return Layer.effect(LinkPreviews, make).pipe(Layer.provide(store));
  }),
);
