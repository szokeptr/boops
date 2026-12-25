/**
 * Reads addresses other people chose, such as a link in a message, from the public internet only.
 * Each redirect is checked, and so is what a name resolved to, inside the connection itself: a name
 * cannot answer once with a public address and then connect to this machine or its network.
 */
// @effect-diagnostics nodeBuiltinImport:off - the check has to sit in the socket's own lookup.
import * as NodeDns from "node:dns";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";

import { isPublicWebHost } from "@t3tools/shared/hostClassification";
import { previewableUrl } from "@t3tools/shared/linkPreview";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Undici from "undici";

// undici is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireUndici = NodeModule.createRequire(import.meta.url);

const MAX_REDIRECTS = 5;
/** Both say what this is; a site that turns one away often answers the other. */
const USER_AGENTS = {
  first: "Mozilla/5.0 (compatible; BoopsLinkPreview/1.0)",
  second: "BoopsLinkPreview/1.0 (like TwitterBot)",
};

export class PublicHttpError extends Schema.TaggedError<PublicHttpError>()("PublicHttpError", {
  host: Schema.String,
  reason: Schema.Literals(["not-public", "too-many-redirects", "too-large", "failed"]),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return `Could not read from ${this.host}: ${this.reason}.`;
  }
}
const isPublicHttpError = Schema.is(PublicHttpError);

export interface PublicResponse {
  /** Where the redirects ended. */
  readonly url: URL;
  readonly status: number;
  /** Lowercase, with its parameters. */
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface PublicRequest {
  readonly url: string;
  readonly accept: string;
  readonly maxBytes: number;
  readonly timeout: Duration.Input;
  readonly introduction?: keyof typeof USER_AGENTS;
  /** Called with everything read so far; true ends the read there, as if the body had ended. */
  readonly enough?: (bytes: Uint8Array) => boolean;
}

export class PublicHttp extends Context.Service<
  PublicHttp,
  { readonly get: (request: PublicRequest) => Effect.Effect<PublicResponse, PublicHttpError> }
>()("boops/linkPreviews/PublicHttp") {}

type Fetch = (url: string, init: Undici.RequestInit) => Promise<Undici.Response>;

type Interfaces = typeof NodeOS.networkInterfaces;

/** The IPv4 address inside one that an IPv6-only network translates. */
function translatedIpv4(address: string): string | null {
  const [, high, low] = /^64:ff9b::([\da-f]{1,4}):([\da-f]{1,4})$/i.exec(address) ?? [];
  if (high === undefined || low === undefined) return null;
  return [high, low]
    .flatMap((part) => [parseInt(part, 16) >> 8, parseInt(part, 16) & 255])
    .join(".");
}

/**
 * Whether an address leads back to this machine or its neighbours although it is a public one: over
 * IPv6, and on a rented server, a site can answer with the very address that asked it. A home
 * router's own public address cannot be known from here.
 */
function isOwnNetwork(address: string, interfaces: Interfaces): boolean {
  const own = new NodeNet.BlockList();
  // Azure's host services answer every machine there on this one.
  own.addAddress("168.63.129.16");
  for (const { address: mine, cidr, family, internal } of Object.values(interfaces()).flatMap(
    (all) => all ?? [],
  )) {
    // Loopback is refused by name already, and its /64 would hold every IPv4 address too.
    if (internal) continue;
    const type = family === "IPv6" ? "ipv6" : "ipv4";
    const prefix = Number(cidr?.split("/")[1] ?? (type === "ipv6" ? 64 : 32));
    own.addSubnet(mine.split("%")[0]!, type === "ipv6" ? Math.min(prefix, 64) : prefix, type);
  }
  const target = translatedIpv4(address) ?? address;
  return own.check(target, NodeNet.isIPv6(target) ? "ipv6" : "ipv4");
}

const isReachable = (address: string, interfaces: Interfaces) =>
  isPublicWebHost(address) && !isOwnNetwork(address, interfaces);

/** Resolves like Node does, and refuses a name when any of its addresses is not public. */
export const publicLookup =
  (resolve: typeof NodeDns.lookup, interfaces: Interfaces): NodeNet.LookupFunction =>
  (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "", 0);
      const [first] = addresses;
      if (!first || addresses.some(({ address }) => !isReachable(address, interfaces))) {
        return callback(
          new PublicHttpError({ host: hostname, reason: "not-public" }) as NodeJS.ErrnoException,
          "",
          0,
        );
      }
      if (options.all) callback(null, addresses);
      else callback(null, first.address, first.family);
    });
  };

/** A fetch whose sockets only open to public addresses. */
export const makePublicFetch = (
  resolve: typeof NodeDns.lookup,
  interfaces: Interfaces = NodeOS.networkInterfaces,
): Fetch => {
  const undici = requireUndici("undici") as typeof Undici;
  const dispatcher = new undici.Agent({
    allowH2: false,
    keepAliveTimeout: 1_000,
    connect: { lookup: publicLookup(resolve, interfaces), timeout: 5_000 },
  });
  return async (url, init) => {
    // Node connects to an address written as such without looking it up.
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    if (NodeNet.isIP(host) !== 0 && !isReachable(host, interfaces)) {
      throw new PublicHttpError({ host, reason: "not-public" });
    }
    return undici.fetch(url, { ...init, dispatcher });
  };
};

const publicHttpError = (host: string) => (cause: unknown) => {
  // The lookup's refusal arrives wrapped in the fetch's own error.
  const inner = cause instanceof Error ? cause.cause : undefined;
  if (isPublicHttpError(cause)) return cause;
  if (isPublicHttpError(inner)) return inner;
  return new PublicHttpError({ host, reason: "failed", cause });
};

async function readBody(
  response: Undici.Response,
  host: string,
  { maxBytes, enough }: Pick<PublicRequest, "maxBytes" | "enough">,
): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  let bytes = new Uint8Array(64 * 1024);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // Counted after decompression, so a small file cannot unpack into a huge one.
      if (length + value.length > maxBytes) {
        if (enough === undefined) throw new PublicHttpError({ host, reason: "too-large" });
        break;
      }
      if (length + value.length > bytes.length) {
        const grown = new Uint8Array(Math.min(maxBytes, (length + value.length) * 2));
        grown.set(bytes.subarray(0, length));
        bytes = grown;
      }
      bytes.set(value, length);
      length += value.length;
      if (enough?.(bytes.subarray(0, length))) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return bytes.subarray(0, length);
}

async function get(
  fetch: Fetch,
  request: PublicRequest,
  signal: AbortSignal,
): Promise<PublicResponse> {
  let next = request.url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const url = previewableUrl(next);
    if (!url) {
      throw new PublicHttpError({
        host: URL.parse(next)?.hostname ?? "an unreadable address",
        reason: "not-public",
      });
    }
    const response = await fetch(url.href, {
      redirect: "manual",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        "user-agent": USER_AGENTS[request.introduction ?? "first"],
        accept: request.accept,
        "accept-language": "en,*;q=0.5",
      },
      signal,
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location !== null) {
      await response.body?.cancel().catch(() => undefined);
      next = URL.parse(location, url.href)?.href ?? location;
      continue;
    }
    return {
      url,
      status: response.status,
      contentType: response.headers.get("content-type")?.toLowerCase() ?? "",
      bytes: await readBody(response, url.hostname, request),
    };
  }
  throw new PublicHttpError({
    host: URL.parse(request.url)?.hostname ?? "an unreadable address",
    reason: "too-many-redirects",
  });
}

export const make = (fetch: Fetch) =>
  PublicHttp.of({
    get: Effect.fn("PublicHttp.get")((request) => {
      const host = URL.parse(request.url)?.hostname ?? "an unreadable address";
      return Effect.tryPromise({
        try: (signal) => get(fetch, request, signal),
        catch: publicHttpError(host),
      }).pipe(
        Effect.timeoutOrElse({
          duration: request.timeout,
          orElse: () => Effect.fail(new PublicHttpError({ host, reason: "failed" })),
        }),
      );
    }),
  });

export const layer = Layer.sync(PublicHttp, () => make(makePublicFetch(NodeDns.lookup)));
