import { characterEntities } from "character-entities";

/** Everything here reads text a stranger wrote, on the server's one thread: no pattern may backtrack. */
export interface PageMetadata {
  readonly title: string | null;
  readonly imageUrl: string | null;
  readonly iconUrl: string | null;
}

const TITLE_MAX_LENGTH = 200;
/** Drawn at 28 points, so this is plenty at three times the density. */
const ICON_PIXELS = 96;

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z][a-z\d]{1,31});/gi, (whole, name: string) => {
    if (name[0] !== "#") {
      return Object.hasOwn(characterEntities, name) ? characterEntities[name]! : whole;
    }
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** One line of plain text, or null when nothing is left of it. */
export function plainLine(text: string | null | undefined): string | null {
  const line = decodeEntities(text ?? "")
    // Controls and direction overrides could make a title read as something it is not.
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2066-\u2069\ufeff]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (line === "") return null;
  const characters = [...line];
  return characters.length <= TITLE_MAX_LENGTH
    ? line
    : `${characters.slice(0, TITLE_MAX_LENGTH - 1).join("")}…`;
}

function attributes(tag: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const [, name, double, single, bare] of tag.matchAll(
    /(?<![^\s"'<>/=])([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g,
  )) {
    const key = name!.toLowerCase();
    if (!found.has(key)) found.set(key, decodeEntities(double ?? single ?? bare ?? "").trim());
  }
  return found;
}

/** Reading past a tag that never closes costs a look through the whole rest of the page. */
const BROKEN_TAGS_ALLOWED = 20;

/** Each whole tag of these names. A stray quote can keep one from closing; the next may be fine. */
function* tagsOf(html: string): Generator<{ readonly name: string; readonly tag: string }> {
  const opener = /<(meta|link|base)(?=[\s/>])/gi;
  const rest = /(?:[^>"']|"[^"]*"|'[^']*')*>/y;
  let broken = 0;
  for (let match = opener.exec(html); match; match = opener.exec(html)) {
    rest.lastIndex = opener.lastIndex;
    const body = rest.exec(html);
    if (!body) {
      broken += 1;
      if (broken > BROKEN_TAGS_ALLOWED) return;
      continue;
    }
    opener.lastIndex = rest.lastIndex;
    yield { name: match[1]!.toLowerCase(), tag: body[0] };
  }
}

const letters = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** "Budapest - Wikipedia" from wikipedia.org is "Budapest": the card names the site itself. */
function withoutSiteName(title: string, siteName: string | undefined, url: URL): string {
  const cut = [...title.matchAll(/ [\p{Pd}|·•] /gu)].at(-1)?.index ?? 0;
  const site = cut > 0 ? letters(title.slice(cut + 3)) : "";
  if (site === "") return title;
  const own = [siteName ?? "", ...url.hostname.split(".").slice(0, -1)].map(letters);
  return own.includes(site) ? title.slice(0, cut).trim() : title;
}

function webUrl(href: string | undefined, base: URL): string | null {
  const url = href ? URL.parse(href, base.href) : null;
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.href : null;
}

/** Bigger is better up to the size drawn; an SVG cannot be turned into a picture here. */
function iconScore(link: ReadonlyMap<string, string>): number {
  if (/svg/i.test(link.get("type") ?? "") || /\.svg(?:$|\?)/i.test(link.get("href") ?? ""))
    return 0;
  const size = Number.parseInt(link.get("sizes") ?? "", 10);
  const known = Number.isFinite(size) && size > 0;
  if (/apple-touch-icon/i.test(link.get("rel") ?? "")) return known ? Math.min(size, 180) : 180;
  return known ? Math.min(size, ICON_PIXELS) : 16;
}

/** What a page says about itself in its head: Open Graph first, then Twitter's tags, then HTML's. */
export function readPageMetadata(html: string, pageUrl: URL): PageMetadata {
  const head = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const metas = new Map<string, string>();
  const icons: Array<{ readonly href: string | undefined; readonly score: number }> = [];
  let base = pageUrl;
  for (const { name, tag } of tagsOf(head)) {
    const values = attributes(tag);
    if (name === "meta") {
      const key = (values.get("property") ?? values.get("name"))?.toLowerCase();
      const content = values.get("content");
      if (key && content && !metas.has(key)) metas.set(key, content);
    } else if (name === "base") {
      base = URL.parse(values.get("href") ?? "", pageUrl.href) ?? base;
    } else if (
      /(?:^|\s)(?:icon|apple-touch-icon(?:-precomposed)?)(?:\s|$)/i.test(values.get("rel") ?? "")
    ) {
      icons.push({ href: values.get("href"), score: iconScore(values) });
    }
  }
  const bestIcon = icons.sort((a, b) => b.score - a.score).find((icon) => icon.score > 0);
  const title =
    plainLine(metas.get("og:title")) ??
    plainLine(metas.get("twitter:title")) ??
    plainLine(/<title\b[^<>]*>([^<]*)/i.exec(head)?.[1]);
  return {
    title: title && withoutSiteName(title, metas.get("og:site_name"), pageUrl),
    imageUrl: webUrl(
      metas.get("og:image:secure_url") ??
        metas.get("og:image") ??
        metas.get("og:image:url") ??
        metas.get("twitter:image") ??
        metas.get("twitter:image:src"),
      base,
    ),
    iconUrl: webUrl(bestIcon?.href, base) ?? webUrl("/favicon.ico", pageUrl),
  };
}

/** The page's text, in the encoding its header or its own markup names. */
export function decodePage(bytes: Uint8Array, contentType: string): string {
  const named =
    /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(
      new TextDecoder("latin1").decode(bytes.subarray(0, 2048)),
    )?.[1];
  try {
    return new TextDecoder(named ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
